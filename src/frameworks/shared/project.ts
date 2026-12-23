import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { isReact } from '../adapter.ts';
import { canIndex, canPreview, type Entry, holdsText, indexable, inspectFile } from './scan.ts';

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
    setup?: string;
    root: string;
    name: string;
    id: string;
    config: string;
    css?: string;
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

export async function viteProject(directory: string, style?: string): Promise<Project> {
    const root = await realpath(directory);
    const name = basename(root);
    const files = await readdir(root);
    const config = files.find((file) => /^vite\.config\.[cm]?[jt]s$/.test(file));

    if (! config || ! (await lstat(join(root, config))).isFile()) {
        throw new Error('Choose a project with a Vite configuration file.');
    }

    let css = style;

    if (! css) {
        for (const ext of ['ts', 'js', 'tsx', 'jsx']) {
            try {
                const file = join(root, 'src/main.' + ext);

                if ((await realpath(file)) !== file || (await lstat(file)).size > 500000) {
                    continue;
                }

                const text = await readFile(file, 'utf8');
                const match = /^\s*import\s*['"](\.\/[^'"]+\.css)['"]/m.exec(text);

                if (! match) {
                    continue;
                }

                const candidate = 'src/' + match[1].slice(2);
                await fileAt(root, candidate);
                css = candidate;
                break;
            } catch {
                /* Continue with conventional stylesheets. */
            }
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
    const stack: string[] = [];
    // The catalog only reads metadata. Match paths encountered by the normal
    // walk, so custom page entries cannot opt files into the project.
    const pages = new Set<string>();
    const excluded = new Set<string>();

    try {
        const manifest = join(root, 'package.json');

        if ((await lstat(manifest)).isFile() && (await lstat(manifest)).size < 500_000) {
            const pkg = JSON.parse(await readFile(manifest, 'utf8'));
            const settings = pkg.penbend;

            if (Array.isArray(settings?.pages)) {
                for (const path of settings.pages) {
                    if (typeof path === 'string') {
                        pages.add(path);
                    }
                }
            }

            if (Array.isArray(settings?.exclude)) {
                for (const path of settings.exclude) {
                    if (typeof path === 'string') {
                        excluded.add(path);
                    }
                }
            }

            const deps = { ...pkg.dependencies, ...pkg.devDependencies };

            for (const [name, label] of Object.entries({
                vue: 'Vue',
                react: 'React',
                tailwindcss: 'Tailwind CSS',
                typescript: 'TypeScript',
            })) {
                if (typeof deps[name] === 'string') {
                    stack.push(label);
                }
            }
        }
    } catch {
        /* Projects can inherit their workspace dependencies. */
    }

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
                    if (
                        /(^|\/)(pages|views|components)(\/|$)/i.test(path) &&
                        /^[\w/-]+$/.test(path)
                    ) {
                        folders.push(path);
                    }

                    await visit(file);
                }

                continue;
            }

            if (
                entry.isFile() &&
                indexable(path) &&
                (! isReact(path) || stack.includes('React') || ! stack.includes('Vue'))
            ) {
                files.push(path);
            }
        }
    }

    await visit(root);
    // Keep file reads bounded even for libraries with thousands of components.
    const queue = files.values();

    async function scan(): Promise<void> {
        for (const path of queue) {
            try {
                const { file, size } = await checkedFile(root, path);

                if (size > 2_000_000) {
                    skipped++;
                    continue;
                }

                const text = await readFile(file, 'utf8');
                const item = await inspectFile(name + '/' + path, text);

                if (! item) {
                    continue;
                }

                if (item.type === 'component' && pages.has(path)) {
                    item.type = 'page';
                }

                entries.push(item);
            } catch {
                skipped++;
            }
        }
    }

    await Promise.all(Array.from({ length: Math.min(8, files.length) }, scan));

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
