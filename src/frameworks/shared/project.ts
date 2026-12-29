import { createHash, randomUUID } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { basename, join, posix, relative } from 'node:path';

import { isReact } from '../adapter.ts';
import { readManifest } from './manifest.ts';
import { pagesOf } from './pages.ts';
import { chmod, rename, rm, writeFile } from './projectWrites.ts';
import {
    canIndex,
    canPreview,
    type Entry,
    holdsText,
    indexable,
    inspectFile,
    isScript,
} from './scan.ts';

export function hash(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

export interface SourceLink {
    name: string;
    root: string;
    folder?: string;
}

export interface Project {
    links?: SourceLink[];
    // The folder with the images of the designs. The project does not have these files yet.
    images?: string;
    // The folder of the project for new images. The default is its public folder, or src/assets.
    imageFolder?: string;
    setup?: string;
    root: string;
    name: string;
    id: string;
    config: string;
    css?: string;
    // The application that a preview runs, in a project that names its start files.
    app?: { start: string; page?: string; pages?: string[] };
    // The files that a build reads, for a host that keeps its result.
    used?: Set<string>;
    // The compiled files of earlier builds.
    modules?: Modules;
}

export interface StoredModule {
    code: string;
    // The text of the file, which other steps of a build still read.
    source: string;
}

export interface StoredSheet {
    sheet: string;
    // The classes that the editor asked for, besides the ones in the files.
    candidates: string[];
}

// The names are paths in the project, with the part of the file that a plugin adds.
export interface Modules {
    get: (id: string) => StoredModule | undefined;
    add: (id: string, code: string) => Promise<void>;
    // The compiled stylesheets, by the text that they come from.
    sheet: (name: string) => Promise<StoredSheet | undefined>;
    addSheet: (name: string, sheet: StoredSheet) => void;
    save: () => Promise<void>;
}

export { indexable };

async function checkedFile(
    root: string,
    path: string,
    allowed = indexable,
): Promise<{ file: string; size: number }> {
    if (! allowed(path) || path.includes('\\') || /[?#\0]/.test(path)) {
        throw new Error('Invalid project path.');
    }

    const file = join(root, path);
    const info = await lstat(file);

    if (! info.isFile() || (await realpath(file)) !== file) {
        throw new Error('Invalid or linked project file.');
    }

    return { file, size: info.size };
}

export { fileAt as previewFile };

export async function fileAt(root: string, path: string): Promise<string> {
    return (await checkedFile(root, path)).file;
}

// A script or language file that holds the text of a component.
export async function textFile(root: string, path: string): Promise<string> {
    return (await checkedFile(root, path, holdsText)).file;
}

export const optionalLimit = 500_000;

// A missing or unreadable file here must not prevent a preview.
export async function optionalFile(root: string, path: string): Promise<string | undefined> {
    const file = join(root, path);

    try {
        const info = await lstat(file);

        if (info.isFile() && info.size <= optionalLimit && (await realpath(file)) === file) {
            return await readFile(file, 'utf8');
        }
    } catch {
        // Continue without the file.
    }
}

// Never leave a half-written file in the project. A check can stop the change at the last moment.
export async function replaceFile(
    file: string,
    contents: string,
    check?: () => Promise<unknown>,
): Promise<void> {
    const staging = file + '.' + randomUUID() + '.tmp';
    const mode = (await lstat(file).catch(() => undefined))?.mode ?? 0o644;

    try {
        await writeFile(staging, contents, { flag: 'wx', mode: 0o600 });
        await chmod(staging, mode & 0o777);
        await check?.();
        await rename(staging, file);
    } finally {
        await rm(staging, { force: true });
    }
}

// Links are granted by the host connection. Never derive roots from imports or preview requests.
export function linkedSource(project: Project, path: string): SourceLink | undefined {
    return project.links?.find((link) => path.startsWith('linked/' + link.name + '/'));
}

export function sourceLocation(project: Project, path: string): { root: string; path: string } {
    const link = linkedSource(project, path);

    if (! link) {
        return { root: project.root, path };
    }

    const local = path.split('/').slice(2).join('/');

    if (link.folder && ! local.startsWith(link.folder + '/')) {
        throw new Error('Outside the linked source folder.');
    }

    return { root: link.root, path: local };
}

export function componentFile(project: Project, path: string): Promise<string> {
    const location = sourceLocation(project, path);

    return fileAt(location.root, location.path);
}

export function sourcePath(project: Project, file: string): string {
    for (const link of project.links ?? []) {
        const path = relative(link.root, file);

        if (canPreview(path) && (! link.folder || path.startsWith(link.folder + '/'))) {
            return 'linked/' + link.name + '/' + path;
        }
    }

    return relative(project.root, file);
}

// A start file often loads the stylesheet of its application.
export async function importedStyle(root: string, start: string): Promise<string | undefined> {
    const text = await optionalFile(root, start);
    const path = /^\s*import\s*['"](\.{1,2}\/[^'"]+\.css)['"]/m.exec(text ?? '')?.[1];

    if (! path) {
        return;
    }

    try {
        const css = posix.join(posix.dirname(start), path);
        await fileAt(root, css);

        return css;
    } catch {
        // Continue with the conventional stylesheets.
    }
}

// These tools build an application without the Vite configuration that Penbend uses.
const otherTools = {
    next: 'Next.js',
    nuxt: 'Nuxt',
    astro: 'Astro',
    gatsby: 'Gatsby',
    'react-scripts': 'Create React App',
    '@vue/cli-service': 'Vue CLI',
};
const viteConfig = /^vite\.config\.[cm]?[jt]s$/;

async function foldersIn(root: string, folder = ''): Promise<string[]> {
    const entries = await readdir(join(root, folder), { withFileTypes: true });

    return entries
        .filter((entry) => entry.isDirectory() && ! /^(\.|node_modules$|vendor$)/.test(entry.name))
        .map((entry) => posix.join(folder, entry.name));
}

// The applications of a repository are often one or two folders deep.
async function appFolders(root: string): Promise<string[]> {
    const folders = await foldersIn(root);
    const deeper = await Promise.all(folders.map((folder) => foldersIn(root, folder)));
    const checked = [...folders, ...deeper.flat()].map(async (folder) => {
        const files = await readdir(join(root, folder));

        return files.some((file) => viteConfig.test(file)) ? [folder] : [];
    });

    return (await Promise.all(checked)).flat().sort();
}

// Say what a folder without a Vite configuration is, and which folder a person can choose.
async function withoutVite(root: string, files: string[]): Promise<string> {
    // Only look around in a repository, not in all folders of a person.
    const isRepository = files.includes('package.json') || files.includes('.git');
    const apps = isRepository ? await appFolders(root).catch(() => []) : [];

    if (apps.length) {
        const names = apps.slice(0, 3).join(' or ');

        return `This folder has no Vite config. Choose the folder of one app, such as ${names}.`;
    }

    const { dependencies } = await readManifest(root);
    const tool = Object.entries(otherTools).find(([name]) => name in dependencies);

    return tool
        ? `This folder uses ${tool[1]}. Penbend needs a Vite config.`
        : 'This folder has no Vite config. Choose the folder of a Vite project.';
}

export async function viteProject(directory: string, style?: string): Promise<Project> {
    const root = await realpath(directory);
    const name = basename(root);
    const files = await readdir(root);
    const config = files.find((file) => viteConfig.test(file));

    if (! config || ! (await lstat(join(root, config))).isFile()) {
        throw new Error(await withoutVite(root, files));
    }

    let css = style;

    if (! css) {
        for (const ext of ['ts', 'js', 'tsx', 'jsx']) {
            css ??= await importedStyle(root, 'src/main.' + ext);
        }
    }

    if (! css) {
        for (const candidate of [
            'resources/css/app.css',
            'src/style.css',
            'src/assets/main.css',
            'src/index.css',
            'src/main.css',
        ]) {
            try {
                await fileAt(root, candidate);
                css = candidate;
                break;
            } catch {
                /* Try the next conventional stylesheet. */
            }
        }
    }

    if (css) {
        if (! css.endsWith('.css')) {
            throw new Error('Expected a project-relative CSS file.');
        }

        await fileAt(root, css);
    }

    const id = hash(root).slice(0, 24);
    const setup = ['penbend.preview.ts', 'penbend.preview.js'].find((file) => files.includes(file));

    if (setup && ! (await lstat(join(root, setup))).isFile()) {
        throw new Error('Preview setup must be a regular file.');
    }

    return { root, name, id, config: join(root, config), css, setup };
}

export interface ProjectIndex {
    linkedSources?: string[];
    id: string;
    name: string;
    css: string | undefined;
    stack: string[];
    config: string;
    setup: string | undefined;
    skipped: number;
    folders: string[];
    entries: Entry[];
}

export async function indexProject(project: Project): Promise<ProjectIndex> {
    const { root, name, id, css } = project;
    const entries: Entry[] = [];
    const texts = new Map<string, string>();
    // The scripts that load something later, such as the router of an application.
    const scripts = new Map<string, string>();
    const manifest = await readManifest(root);
    const excluded = new Set(manifest.excluded);
    const labels = {
        vue: 'Vue',
        react: 'React',
        tailwindcss: 'Tailwind CSS',
        typescript: 'TypeScript',
    };
    const stack = Object.entries(labels).flatMap(([name, label]) =>
        typeof manifest.dependencies[name] === 'string' ? [label] : [],
    );

    const folders: string[] = [];
    const files: string[] = [];
    let skipped = 0;

    async function visit(directory: string): Promise<void> {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const file = join(directory, entry.name);
            const path = relative(root, file);

            if (excluded.has(path)) {
                continue;
            }

            if (entry.isDirectory()) {
                if (canIndex(path + '/entry.vue')) {
                    if (/(^|\/)components(\/|$)/i.test(path) && /^[\w/-]+$/.test(path)) {
                        folders.push(path);
                    }

                    await visit(file);
                }

                continue;
            }

            const isShown =
                indexable(path) &&
                (! isReact(path) || stack.includes('React') || ! stack.includes('Vue'));

            if (entry.isFile() && (isShown || isScript(path))) {
                files.push(path);
            }
        }
    }

    await visit(root);
    // Keep file reads bounded even for libraries with thousands of components.
    const queue = files.values();

    async function scan(): Promise<void> {
        for (const path of queue) {
            const isShown = indexable(path);

            try {
                const { file, size } = await checkedFile(root, path, canPreview);

                if (size > 2_000_000) {
                    throw new Error('This file is too large.');
                }

                const text = await readFile(file, 'utf8');
                const items = isShown ? await inspectFile(name + '/' + path, text) : [];

                if (items.length) {
                    entries.push(...items);
                    texts.set(items[0].path, text);
                } else if (/\bimport\s*\(/.test(text)) {
                    scripts.set(name + '/' + path, text);
                }
            } catch {
                // Nobody looks for a script in the list.
                skipped += isShown ? 1 : 0;
            }
        }
    }

    await Promise.all(Array.from({ length: Math.min(8, files.length) }, scan));

    const pages = new Set(pagesOf(texts, scripts));
    // Only the main component of a file can be a page, and it is the first one.
    const mains = new Map(entries.toReversed().map((entry) => [entry.path, entry]));

    for (const entry of entries) {
        if (entry.type !== 'css') {
            const isMain = mains.get(entry.path) === entry;
            entry.type = isMain && pages.has(entry.path) ? 'page' : 'component';
        }
    }

    return {
        linkedSources: project.links?.map((link) => 'linked/' + link.name + '/'),
        id,
        name,
        css,
        stack,
        config: basename(project.config),
        setup: project.setup,
        skipped,
        folders: folders.sort(
            (first, second) => first.length - second.length || first.localeCompare(second),
        ),
        entries: entries.sort((first, second) => first.path.localeCompare(second.path)),
    };
}
