import { createHash, randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { imageFolder } from '../core/images.ts';
import { optionalFile } from '../frameworks/shared/project.ts';
import { usableFolder } from '../frameworks/shared/projectImages.ts';
import { viteProject } from '../frameworks/shared/vite.ts';
import { findFolder } from './folders.ts';

export interface Input {
    dir: string;
    css?: string;
}

interface Saved {
    id: string;
    name: string;
    root: string;
    css?: string;
    imageFolder?: string;
    identity: string;
}

export interface Connected {
    id: string;
    name: string;
    config: string;
    root?: string;
    css?: string;
    imageFolder?: string;
    example?: boolean;
    aliases?: string[];
    stack?: string;
}

async function stackOf(root: string): Promise<string | undefined> {
    try {
        const path = join(root, 'package.json');

        if ((await realpath(path)) !== path || (await stat(path)).size > 500000) {
            return;
        }

        const pkg = JSON.parse(await readFile(path, 'utf8'));
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };

        return [deps.react && 'React', deps.vue && 'Vue', deps.tailwindcss && 'Tailwind CSS']
            .filter(Boolean)
            .join(' · ');
    } catch {
        return;
    }
}

const atlas = fileURLToPath(new URL('../../examples/vue/atlas', import.meta.url));
const editor = fileURLToPath(new URL('../..', import.meta.url));

// The bundled example used to be connected by its absolute path and was
// deliberately excluded from the user's registry of relinkable projects.
export function exampleAliases(root: string): string[] {
    const paths = [join(root, 'samples/atlas')];

    if (basename(root) === 'editor') {
        paths.push(join(root, '../penbend/samples/atlas'));
    }

    return paths.map((path) => createHash('sha256').update(path).digest('hex').slice(0, 24));
}

// Each project has a private folder outside its own files.
export function storageOf(id: string, home = homedir()): string {
    return join(home, '.penbend', 'connections', id);
}

async function identity(root: string): Promise<string> {
    const { dev, ino } = await stat(root, { bigint: true });

    return dev + ':' + ino;
}

// Penbend reads and writes each connected folder. Remember directory identities outside the
// portable document, and require a new trust decision if a path has been replaced.
export interface Connections {
    projects: Connected[];
    missing: () => { id: string; name: string; root: string }[];
    // The reason that the folder in which Penbend started is not a project here.
    problem: () => string | undefined;
    update: (data: { path?: string; replace?: string; forget?: string }) => Promise<void>;
    // Keep the folder of a project for new images.
    imageFolder: (id: string, imageFolder: string) => Promise<void>;
    cleanup: () => void;
}

export async function connections(
    library: string,
    inputs: Input[],
    cwd = process.cwd(),
    home = homedir(),
): Promise<Connections> {
    const base = join(home, '.penbend');
    const designs = await realpath(library);
    const images = join(designs, imageFolder);
    const key = createHash('sha256').update(designs).digest('hex');
    const registry = join(base, 'libraries', key + '.json');
    await mkdir(join(base, 'libraries'), { recursive: true, mode: 0o700 });
    let saved: Saved[] = [];

    try {
        saved = JSON.parse(await readFile(registry, 'utf8'));

        if (
            ! Array.isArray(saved) ||
            saved.some((saved) => ! /^[0-9a-f]{24}$/.test(saved.id) || ! isAbsolute(saved.root))
        ) {
            throw new Error('Invalid connection settings.');
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
        }
    }

    const projects: Connected[] = [];
    let problem: string | undefined;
    const configs = new Set<string>();

    function cleanup(): void {
        for (const file of configs) {
            try {
                unlinkSync(file);
            } catch {
                /* Already removed. */
            }
        }

        configs.clear();
        process.off('exit', cleanup);
    }

    process.once('exit', cleanup);

    async function replaceFile(path: string, data: unknown): Promise<void> {
        const temp = path + '.' + randomUUID();
        await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
        await rename(temp, path);
    }

    async function persist(next: Saved[]): Promise<void> {
        await replaceFile(registry, next);
        saved = next;
    }

    async function connect(input: Input, replace?: string, example = false): Promise<void> {
        const root = await realpath(input.dir);
        const previous = saved.find((saved) =>
            replace ? saved.id === replace : saved.root === root,
        );
        const style = input.css ?? previous?.css;
        const project = await viteProject(root, style);
        const id = previous?.id ?? project.id;

        if (! previous && saved.some((saved) => saved.id === id)) {
            throw new Error(
                'This location previously belonged to another folder. Relink it first.',
            );
        }

        const name = previous?.name ?? project.name;
        const active = projects.find((connected) => connected.root === root || connected.id === id);

        if (
            active ||
            (replace &&
                (! previous || saved.some((saved) => saved.id !== replace && saved.root === root)))
        ) {
            throw new Error(
                'This folder is already connected or the original connection is unavailable.',
            );
        }

        const storage = storageOf(id, home);
        await mkdir(storage, { recursive: true, mode: 0o700 });
        const config = join(storage, 'vite-local-' + randomUUID() + '.json');
        const imageFolder = previous?.imageFolder;
        const record = {
            root,
            id,
            name,
            css: project.css,
            images,
            imageFolder,
        };
        await writeFile(config, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
        configs.add(config);

        if (! example) {
            const item = {
                id,
                name,
                root,
                css: style,
                imageFolder,
                identity: await identity(root),
            };

            if (JSON.stringify(item) !== JSON.stringify(previous)) {
                await persist([...saved.filter((saved) => saved.id !== id), item]);
            }
        }

        projects.push({
            id,
            name,
            config,
            root,
            css: project.css,
            imageFolder,
            example,
            aliases: example
                ? exampleAliases(editor).filter(
                      (alias) => ! saved.some((saved) => saved.id === alias),
                  )
                : undefined,
            stack: await stackOf(root),
        });
    }

    // Explicit project lists stay isolated from the other remembered folders.
    for (const input of inputs) {
        await connect(input, undefined, (await realpath(input.dir)) === atlas);
    }

    if (! inputs.length) {
        const directory = await realpath(cwd);

        if (directory !== (await realpath(editor))) {
            // A person can start Penbend in any folder. Only a project has something to explain.
            const isPackage = (await optionalFile(directory, 'package.json')) !== undefined;
            const detected = await viteProject(directory).catch((error: Error) => {
                problem = isPackage ? error.message : undefined;
            });

            if (detected && ! saved.some((saved) => saved.root === directory)) {
                const current = await identity(directory);
                const moved = saved.find((saved) => saved.identity === current);

                if (! moved) {
                    await connect({ dir: directory });
                }
            }
        }

        for (const item of saved) {
            if (projects.some((connected) => connected.id === item.id)) {
                continue;
            }

            try {
                if (
                    (await realpath(item.root)) === item.root &&
                    (await identity(item.root)) === item.identity
                ) {
                    await connect({ dir: item.root });
                }
            } catch {
                /* Keep unavailable checkouts visible for explicit relinking. */
            }
        }

        projects.sort(
            (first, second) => Number(second.root === directory) - Number(first.root === directory),
        );

        if (! projects.some((connected) => connected.root === atlas)) {
            await connect({ dir: atlas }, undefined, true);
        }
    }

    function missing(): { id: string; name: string; root: string }[] {
        return inputs.length
            ? []
            : saved
                  .filter((saved) => ! projects.some((connected) => connected.id === saved.id))
                  .map(({ id, name, root }) => ({ id, name, root }));
    }

    let busy = false;

    async function exclusive(change: () => Promise<void>): Promise<void> {
        if (busy) {
            throw new Error('Another connection is being updated.');
        }

        busy = true;

        try {
            await change();
        } finally {
            busy = false;
        }
    }

    function update(data: { path?: string; replace?: string; forget?: string }): Promise<void> {
        return exclusive(async () => {
            if (data.forget) {
                const index = projects.findIndex(
                    (connected) => connected.id === data.forget && ! connected.example,
                );

                if (index < 0 && ! missing().some((source) => source.id === data.forget)) {
                    throw new Error('Unknown folder.');
                }

                await persist(saved.filter((saved) => saved.id !== data.forget));

                if (index >= 0) {
                    const [removed] = projects.splice(index, 1);
                    unlinkSync(removed.config);
                    configs.delete(removed.config);
                }

                return;
            }

            if (data.replace && ! missing().some((source) => source.id === data.replace)) {
                throw new Error('Unknown folder.');
            }

            const dir = await findFolder(data.path, home);
            await connect({ dir }, data.replace);
            problem = undefined;
        });
    }

    function chooseFolder(id: string, imageFolder: string): Promise<void> {
        return exclusive(async () => {
            const project = projects.find((connected) => connected.id === id);

            if (! project || ! usableFolder(imageFolder)) {
                throw new Error('Choose a folder in this project.');
            }

            const record = JSON.parse(await readFile(project.config, 'utf8'));
            await replaceFile(project.config, { ...record, imageFolder });
            project.imageFolder = imageFolder;

            if (! project.example) {
                await persist(
                    saved.map((item) => (item.id === id ? { ...item, imageFolder } : item)),
                );
            }
        });
    }

    return {
        projects,
        missing,
        problem: () => problem,
        update,
        imageFolder: chooseFolder,
        cleanup,
    };
}
