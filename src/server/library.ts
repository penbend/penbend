import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, readdir, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { mostCanvases } from '../core/canvasFiles.ts';
import { imageFolder, validImage } from '../core/images.ts';

import type { DesignDoc } from '../core/document.ts';

export const limit = 32 * 1024 * 1024;
// A person can choose a large folder, for example the one with all documents.
const deepestFolder = 3;

type Portable = DesignDoc & { format: 'penbend'; version: 1 };

export function decode(value: unknown): Portable {
    const portable = value as Portable;

    if (portable?.format !== 'penbend' || portable.version !== 1) {
        throw new Error('Unsupported Penbend file version.');
    }

    if (! Array.isArray(portable.canvases) || portable.canvases.length > mostCanvases) {
        throw new Error('Invalid canvas list.');
    }

    const ids = new Set<string>();

    for (const canvas of portable.canvases) {
        const { id, name, page } = canvas;

        if (
            typeof id !== 'string' ||
            ! /^(playground|[a-f0-9]{32})$/.test(id) ||
            ids.has(id) ||
            typeof name !== 'string' ||
            ! name.trim() ||
            name.length > 60 ||
            ! Number.isSafeInteger(page?.serial) ||
            ! page.tokens ||
            typeof page.tokens !== 'object' ||
            Array.isArray(page.tokens) ||
            ! Array.isArray(page.nodes)
        ) {
            throw new Error('Invalid canvas.');
        }

        ids.add(id);
        const parents = new Map<string, string | undefined>();

        for (const node of page.nodes) {
            if (
                typeof node?.id !== 'string' ||
                ! node.id ||
                parents.has(node.id) ||
                ! ['frame', 'rect', 'circle', 'text', 'image', 'card', 'vue'].includes(node.kind)
            ) {
                throw new Error('Invalid layer.');
            }

            if (node.image !== undefined && ! validImage(node.image)) {
                throw new Error('Invalid image name.');
            }

            parents.set(node.id, node.parent ?? undefined);
        }

        const checked = new Set<string>();

        for (const start of parents.keys()) {
            const path = new Set<string>();
            let key: string | undefined = start;

            while (key != null && ! checked.has(key)) {
                if (! parents.has(key) || path.has(key)) {
                    throw new Error('Invalid layer ancestry.');
                }

                path.add(key);
                key = parents.get(key);
            }

            for (const item of path) {
                checked.add(item);
            }
        }
    }

    if (! ids.has('playground') || ! ids.has(portable.active)) {
        throw new Error('Missing canvas.');
    }

    return portable;
}

function digest(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
}

function valid(name: string): boolean {
    return !! name && ! name.startsWith('.') && ! /[\\/:\p{Cc}]/u.test(name);
}

export class RevisionConflict extends Error {}

export interface LibraryEntry {
    name: string;
    folder: boolean;
    // The time of the last change of a design, in milliseconds.
    changed?: number;
}

export interface DesignLibrary {
    list(path?: string): Promise<LibraryEntry[]>;
    // The designs in the folder and its subfolders, with the last changed design first.
    designs(): Promise<{ file: string; changed: number }[]>;
    stamp(path: string): Promise<string>;
    open(path: string): Promise<{ path: string; revision: string; document: Portable }>;
    save(
        path: string,
        value: unknown,
        revision: string | null,
    ): Promise<{ path: string; revision: string }>;
}

export function createLibrary(root: string): DesignLibrary {
    async function folder(path: string): Promise<string> {
        let directory = root;

        for (const part of path ? path.split('/') : []) {
            if (! valid(part)) {
                throw new Error('Invalid folder.');
            }

            directory = join(directory, part);

            if (! (await lstat(directory)).isDirectory()) {
                throw new Error('Choose a local directory.');
            }
        }

        return directory;
    }

    async function file(path: string): Promise<string> {
        const parts = path.split('/');
        const name = parts.pop()!;

        if (path.startsWith('/') || ! valid(name) || ! name.endsWith('.penbend')) {
            throw new Error('Choose a .penbend file.');
        }

        return join(await folder(parts.join('/')), name);
    }

    async function read(target: string): Promise<string> {
        const handle = await open(
            target,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );

        try {
            const stat = await handle.stat();

            if (! stat.isFile() || stat.size > limit) {
                throw new Error('Expected a design file up to 32 MB.');
            }

            return await handle.readFile('utf8');
        } finally {
            await handle.close();
        }
    }

    async function list(path = ''): Promise<LibraryEntry[]> {
        const directory = await folder(path);
        const entries = (await readdir(directory, { withFileTypes: true })).filter(
            (entry) =>
                valid(entry.name) &&
                entry.name !== imageFolder &&
                (entry.isDirectory() || (entry.isFile() && entry.name.endsWith('.penbend'))),
        );
        const listed = entries.map(async (entry): Promise<LibraryEntry> => {
            if (entry.isDirectory()) {
                return { name: entry.name, folder: true };
            }

            const { mtimeMs } = await lstat(join(directory, entry.name));

            return { name: entry.name, folder: false, changed: mtimeMs };
        });

        return (await Promise.all(listed)).sort(
            (first, second) =>
                Number(second.folder) - Number(first.folder) ||
                first.name.localeCompare(second.name),
        );
    }

    async function designsIn(
        path: string,
        depth: number,
    ): Promise<{ file: string; changed: number }[]> {
        const entries = await list(path).catch(() => []);
        const found = entries.map(async ({ name, changed }) => {
            const file = [path, name].filter(Boolean).join('/');

            if (changed !== undefined) {
                return [{ file, changed }];
            }

            return depth && name !== 'node_modules' ? designsIn(file, depth - 1) : [];
        });

        return (await Promise.all(found)).flat();
    }

    return {
        list,
        async designs() {
            const found = await designsIn('', deepestFolder);

            return found.sort((first, second) => second.changed - first.changed);
        },
        async stamp(path: string): Promise<string> {
            const stat = await lstat(await file(path), { bigint: true });

            if (! stat.isFile() || stat.size > limit) {
                throw new Error('Expected a design file up to 32 MB.');
            }

            return digest([stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/'));
        },
        async open(path: string): Promise<{ path: string; revision: string; document: Portable }> {
            const raw = await read(await file(path));

            return { path, revision: digest(raw), document: decode(JSON.parse(raw)) };
        },
        async save(
            path: string,
            value: unknown,
            revision: string | null,
        ): Promise<{ path: string; revision: string }> {
            const raw = JSON.stringify(decode(value), null, 2) + '\n';

            if (Buffer.byteLength(raw) > limit) {
                throw new Error('Design exceeds 32 MB.');
            }

            const target = await file(path);
            const temporary = join(dirname(target), '.' + randomUUID() + '.tmp');
            const handle = await open(temporary, 'wx', 0o600);

            try {
                try {
                    await handle.writeFile(raw);
                    await handle.sync();
                } finally {
                    await handle.close();
                }

                if (revision === null) {
                    await link(temporary, target);
                } else {
                    const lock = target + '.lock';
                    const guard = await open(lock, 'wx', 0o600);

                    try {
                        if (digest(await read(target)) !== revision) {
                            throw new RevisionConflict('Design changed on disk. Save a copy.');
                        }

                        await rename(temporary, target);
                    } finally {
                        await guard.close();
                        await unlink(lock);
                    }
                }
            } finally {
                await unlink(temporary).catch(() => undefined);
            }

            return { path, revision: digest(raw) };
        },
    };
}
