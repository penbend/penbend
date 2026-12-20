import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, readdir, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { DesignDoc } from '../../resources/ts/document.ts';

export const limit = 32 * 1024 * 1024;
type Portable = DesignDoc & { format: 'penbend'; version: 1 }

export function decode(value: unknown): Portable {
    const doc = value as Portable;
    if (doc?.format !== 'penbend' || doc.version !== 1) throw Error('Unsupported Penbend file version.');
    if (! Array.isArray(doc.canvases) || doc.canvases.length > 200) throw Error('Invalid canvas list.');
    const ids = new Set<string>();
    for (const canvas of doc.canvases) {
        const { id, name, page } = canvas;
        if (typeof id !== 'string' || ! /^(playground|[a-f0-9]{32})$/.test(id) || ids.has(id) ||
            typeof name !== 'string' || ! name.trim() || name.length > 60 ||
            ! Number.isSafeInteger(page?.serial) || ! page.tokens || typeof page.tokens !== 'object' ||
            Array.isArray(page.tokens) || ! Array.isArray(page.nodes)) throw Error('Invalid canvas.');
        ids.add(id);
        const parents = new Map<string, string | undefined>();
        for (const node of page.nodes) {
            if (typeof node?.id !== 'string' || ! node.id || parents.has(node.id) ||
                ! ['frame', 'rect', 'circle', 'text', 'image', 'card', 'vue'].includes(node.kind)) throw Error('Invalid layer.');
            parents.set(node.id, node.parent ?? undefined);
        }
        const checked = new Set<string>();
        for (const start of parents.keys()) {
            const path = new Set<string>();
            let key: string | undefined = start;
            while (key != null && ! checked.has(key)) {
                if (! parents.has(key) || path.has(key)) throw Error('Invalid layer ancestry.');
                path.add(key);
                key = parents.get(key);
            }
            for (const item of path) checked.add(item);
        }
    }
    if (! ids.has('playground') || ! ids.has(doc.active)) throw Error('Missing canvas.');
    return doc;
}

const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');
const valid = (name: string) => !! name && ! name.startsWith('.') && ! /[\\/:\p{Cc}]/u.test(name);
export function createLibrary(root: string) {
    async function folder(path: string) {
        let directory = root;
        for (const part of path ? path.split('/') : []) {
            if (! valid(part)) throw Error('Invalid folder.');
            directory = join(directory, part);
            if (! (await lstat(directory)).isDirectory()) throw Error('Choose a local directory.');
        }
        return directory;
    }
    async function file(path: string) {
        const parts = path.split('/');
        const name = parts.pop()!;
        if (path.startsWith('/') || ! valid(name) || ! name.endsWith('.penbend')) throw Error('Choose a .penbend file.');
        return join(await folder(parts.join('/')), name);
    }
    async function read(target: string) {
        const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            const stat = await handle.stat();
            if (! stat.isFile() || stat.size > limit) throw Error('Expected a design file up to 32 MB.');
            return await handle.readFile('utf8');
        } finally {
            await handle.close();
        }
    }
    return {
        async list(path = '') {
            const entries = await readdir(await folder(path), { withFileTypes: true });
            return entries.filter(e => valid(e.name) && (e.isDirectory() || (e.isFile() && e.name.endsWith('.penbend'))))
                .map(e => ({ name: e.name, folder: e.isDirectory() }))
                .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
        },
        async open(path: string) {
            const raw = await read(await file(path));
            return { path, revision: digest(raw), document: decode(JSON.parse(raw)) };
        },
        async save(path: string, value: unknown, revision: string | null) {
            const raw = JSON.stringify(decode(value), null, 2) + '\n';
            if (Buffer.byteLength(raw) > limit) throw Error('Design exceeds 32 MB.');
            const target = await file(path);
            const tmp = join(dirname(target), '.' + randomUUID() + '.tmp');
            const handle = await open(tmp, 'wx', 0o600);
            try {
                try {
                    await handle.writeFile(raw);
                    await handle.sync();
                } finally {
                    await handle.close();
                }
                if (revision === null) {
                    await link(tmp, target);
                } else {
                    const lock = target + '.lock';
                    const guard = await open(lock, 'wx', 0o600);
                    try {
                        if (digest(await read(target)) !== revision) throw Error('Design changed on disk. Save a copy.');
                        await rename(tmp, target);
                    } finally {
                        await guard.close();
                        await unlink(lock);
                    }
                }
            } finally {
                await unlink(tmp).catch(() => undefined);
            }
            return { path, revision: digest(raw) };
        },
    };
}
