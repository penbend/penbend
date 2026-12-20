import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLibrary, limit } from './library.ts';

import type { Connected, connections } from './connections.ts';

type Options = {
    dir: string
    dist: string
    port: number
    projects: Connected[]
    folders?: Awaited<ReturnType<typeof connections>>
    cloud?: string
}
const allowed = new Set(['preview', 'review', 'theme', 'apply', 'batch', 'restore', 'recover',
    'changes', 'create', 'plan', 'impact', 'inputs', 'targets']);
const writes = new Set(['theme', 'apply', 'batch', 'restore', 'recover', 'create']);
const types: Record<string, string> = {
    '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
async function body(req: IncomingMessage) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) throw Error('Request too large.');
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function command(input: object, config?: string) {
    const script = config ? '../vite-command.ts' : '../command.ts';
    const entry = import.meta.url.endsWith('.js') ? script.replace(/\.ts$/, '.js') : script;
    const file = fileURLToPath(new URL(entry, import.meta.url));
    return new Promise<Record<string, unknown>>((resolve, reject) => {
        const { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot } = process.env;
        const child = execFile(process.execPath, config ? [file, config] : [file], {
            timeout: 60000, maxBuffer: 64 * 1024 * 1024, env: { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot },
        }, (err, stdout) => {
            try {
                const result = JSON.parse(stdout.split('\nCANVAS_RESULT ').at(- 1)!.trim().split('\n')[0]);
                if (err && ! result.error) throw err;
                resolve(result);
            } catch {
                reject(Error('Project command failed. Check the connected folder and its dependencies.'));
            }
        });
        child.stdin?.on('error', reject);
        child.stdin?.end(JSON.stringify(input));
    });
}

export async function launch({ dir, dist, projects, folders, port, cloud }: Options) {
    const root = await realpath(dir);
    const library = createLibrary(root);
    const token = randomBytes(32).toString('hex');
    const page = (await readFile(join(dist, 'index.html'), 'utf8')).replace('__TOKEN__', token);
    let url = '';
    const server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        const reply = (code: number, data: unknown = {}) => {
            res.writeHead(code, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(data));
        };
        try {
            if ('http://' + req.headers.host !== url || (req.headers.origin && req.headers.origin !== url))
                return reply(403);
            const { pathname, searchParams } = new URL(req.url!, url);
            if (req.method === 'GET' && pathname === '/') {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                return res.end(page);
            }
            if (req.method === 'GET' && /^\/(?:(?:assets|photos)\/[\w.-]+|favicon\.(?:ico|svg)|(?:apple-touch-icon|penbend)\.png)$/.test(pathname)) {
                const type = types[extname(pathname)];
                if (! type) return reply(404);
                const contents = await readFile(join(dist, pathname));
                res.writeHead(200, { 'Content-Type': type });
                return res.end(contents);
            }
            if (! /^\/(?:local\/|vite-|project$|apply$)/.test(pathname)) return reply(404);
            if (req.headers['x-csrf-token'] !== token) return reply(403);
            const get = req.method === 'GET';
            if (! get && (req.method !== 'POST' || req.headers.origin !== url ||
                req.headers['content-type'] !== 'application/json')) return reply(403);
            const data = get ? {} : await body(req);
            const update = ! get && pathname === '/local/connect' && folders;
            if (update) await update.update(data);
            if (pathname === '/local/info' || update) return reply(200, {
                root, cloud, missing: folders?.missing(),
                projects: projects.map(({ id, name, writable, root, css, stack, example }) => ({ id, name, writable, root, css, stack, example })),
            });
            if (pathname === '/local/list') return reply(200, await library.list(data.folder));
            if (pathname === '/local/open') return reply(200, await library.open(data.path));
            if (! get && pathname === '/local/save')
                return reply(200, await library.save(data.path, data.document, data.revision));
            const example = pathname === '/project' && get || pathname === '/apply' && ! get;
            const action = pathname === '/vite-project' && get ? 'index' : pathname.slice(6);
            if (! example && (! pathname.startsWith('/vite-') || (get ? action !== 'index' : ! allowed.has(action))))
                return reply(404);
            const id = get ? searchParams.get('id') : data.id;
            const project = id ? projects.find(p => p.id === id) : projects[0];
            if (! example && ! project) return reply(404, { error: 'Reconnect the project from Local files.' });
            if (! example && writes.has(action) && ! project?.writable)
                return reply(403, { error: 'Restart with --write for this trusted source.' });
            const result = example
                ? await command({ ...data, action: get ? 'inspect' : 'apply' })
                : await command({ ...data, action }, project!.config);
            reply(result.conflict ? 409 : result.error ? 422 : 200, result);
        } catch (e) {
            const code = (e as NodeJS.ErrnoException).code;
            if (code === 'EEXIST') return reply(409, { error: 'File already exists or is being saved. Choose another name.' });
            if (code) return reply(400, { error: 'Cannot access this file or directory.' });
            reply(422, { error: e instanceof SyntaxError ? 'Invalid JSON document.' : (e as Error).message });
        }
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (! address || typeof address === 'string') throw Error('Could not bind to localhost.');
    url = 'http://127.0.0.1:' + address.port;
    return { url, close: () => { server.close(); folders?.cleanup(); } };
}
