import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type SourceLink, viteProject } from '../frameworks/shared/project.ts';
import { createLibrary, limit, RevisionConflict } from './library.ts';
import { sourceStatus } from './sourceStatus.ts';

import type { Connected, connections } from './connections.ts';

interface LocalRequest {
    folder?: string;
    path?: string;
    document?: unknown;
    revision?: string | null;
    stamp?: string;
    paths?: string[];
    id?: string;
}

interface Options {
    dir: string;
    dist: string;
    port: number;
    projects: Connected[];
    folders?: Awaited<ReturnType<typeof connections>>;
    cloud?: string;
}

const allowed = new Set([
    'preview',
    'status',
    'review',
    'rule',
    'rule-apply',
    'theme',
    'apply',
    'batch',
    'restore',
    'recover',
    'changes',
    'create',
    'plan',
    'impact',
    'inputs',
    'targets',
]);
const writes = new Set(['rule-apply', 'theme', 'apply', 'batch', 'restore', 'recover', 'create']);
const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
};

async function body(request: IncomingMessage): Promise<LocalRequest> {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of request) {
        size += chunk.length;

        if (size > limit) {
            throw new Error('Request too large.');
        }

        chunks.push(chunk);
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function command(input: object, config: string): Promise<Record<string, unknown>> {
    const script = './vite-command.ts';
    const entry = import.meta.url.endsWith('.js') ? script.replace(/\.ts$/, '.js') : script;
    const file = fileURLToPath(new URL(entry, import.meta.url));

    return new Promise<Record<string, unknown>>((resolve, reject) => {
        const { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot } = process.env;
        const child = execFile(
            process.execPath,
            [file, config],
            {
                timeout: 60000,
                maxBuffer: 64 * 1024 * 1024,
                env: { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot },
            },
            (currentError, stdout) => {
                try {
                    const result = JSON.parse(
                        stdout.split('\nCANVAS_RESULT ').at(-1)!.trim().split('\n')[0],
                    );

                    if (currentError && ! result.error) {
                        throw currentError;
                    }

                    resolve(result);
                } catch {
                    reject(
                        Error(
                            'Project command failed. Check the connected folder and its dependencies.',
                        ),
                    );
                }
            },
        );
        child.stdin?.on('error', reject);
        child.stdin?.end(JSON.stringify(input));
    });
}

export async function launch({
    dir: currentDirectory,
    dist,
    projects,
    folders,
    port,
    cloud,
}: Options): Promise<{ url: string; close: () => void }> {
    const root = await realpath(currentDirectory);
    const library = createLibrary(root);
    const token = randomBytes(32).toString('hex');
    const page = (await readFile(join(dist, 'index.html'), 'utf8')).replace('__TOKEN__', token);
    let url = '';
    const server = createServer(async (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Frame-Options', 'DENY');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

        function reply(code: number, data: unknown = {}): void {
            response.writeHead(code, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(data));
        }

        try {
            if (
                'http://' + request.headers.host !== url ||
                (request.headers.origin && request.headers.origin !== url)
            ) {
                return reply(403);
            }

            const { pathname, searchParams } = new URL(request.url!, url);

            if (request.method === 'GET' && pathname === '/') {
                response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

                return response.end(page);
            }

            if (
                request.method === 'GET' &&
                /^\/(?:(?:assets|photos)\/[\w.-]+|favicon\.(?:ico|svg)|(?:apple-touch-icon|penbend)\.png)$/.test(
                    pathname,
                )
            ) {
                const type = types[extname(pathname)];

                if (! type) {
                    return reply(404);
                }

                const contents = await readFile(join(dist, pathname));
                response.writeHead(200, { 'Content-Type': type });

                return response.end(contents);
            }

            if (! /^\/(?:local\/|vite-)/.test(pathname)) {
                return reply(404);
            }

            if (request.headers['x-csrf-token'] !== token) {
                return reply(403);
            }

            const get = request.method === 'GET';

            if (
                ! get &&
                (request.method !== 'POST' ||
                    request.headers.origin !== url ||
                    request.headers['content-type'] !== 'application/json')
            ) {
                return reply(403);
            }

            const data: LocalRequest = get ? {} : await body(request);
            const update = ! get && pathname === '/local/connect' && folders;

            if (update) {
                await update.update(data);
            }

            if (pathname === '/local/info' || update) {
                return reply(200, {
                    root,
                    cloud,
                    missing: folders?.missing(),
                    projects: projects.map(
                        ({ id, name, writable, root, css, stack, example, aliases }) => ({
                            id,
                            name,
                            writable,
                            root,
                            css,
                            stack,
                            example,
                            aliases,
                        }),
                    ),
                });
            }

            if (pathname === '/local/list') {
                return reply(200, await library.list(data.folder));
            }

            if (pathname === '/local/open') {
                return reply(200, await library.open(data.path!));
            }

            if (! get && pathname === '/local/changes') {
                // Sample before reading so a replacement during the read is detected next time.
                const stamp = await library.stamp(data.path!);

                if (stamp === data.stamp) {
                    return reply(200, { stamp });
                }

                const opened = await library.open(data.path!);

                return reply(
                    200,
                    opened.revision === data.revision ? { stamp } : { stamp, opened },
                );
            }

            if (! get && pathname === '/local/save') {
                return reply(200, await library.save(data.path!, data.document, data.revision!));
            }

            const action = pathname === '/vite-project' && get ? 'index' : pathname.slice(6);

            if (
                ! pathname.startsWith('/vite-') ||
                (get ? action !== 'index' : ! allowed.has(action))
            ) {
                return reply(404);
            }

            const id = get ? searchParams.get('id') : data.id;
            const project = id ? projects.find((connected) => connected.id === id) : projects[0];

            if (! project) {
                return reply(404, { error: 'Reconnect the project from Local files.' });
            }

            if (writes.has(action) && ! project?.writable) {
                return reply(403, { error: 'Restart with --write for this trusted source.' });
            }

            // The local host can check inputs without starting Vite or a child process.
            if (action === 'status' && project.root && data.id === project.id) {
                const connected = await viteProject(project.root, project.css);

                if (connected.root !== project.root) {
                    return reply(409, { error: 'The project path changed. Reconnect the folder.' });
                }

                // Preview resolves package links from the host connection. Check the same
                // grants on every poll so a revoked link stops resolving immediately.
                if (
                    Array.isArray(data.paths) &&
                    data.paths.some(
                        (path) => typeof path === 'string' && path.startsWith('linked/'),
                    )
                ) {
                    const config: { root: string; links?: SourceLink[] } = JSON.parse(
                        await readFile(project.config, 'utf8'),
                    );

                    if (config.root !== connected.root) {
                        return reply(409, {
                            error: 'The project path changed. Reconnect the folder.',
                        });
                    }

                    connected.links = config.links;
                }

                const revisions = await sourceStatus(connected, data.paths!);

                return reply(200, { revisions });
            }

            const result = await command({ ...data, action }, project.config);

            if (result.conflict) {
                return reply(409, result);
            }

            reply(result.error ? 422 : 200, result);
        } catch (currentError) {
            const code = (currentError as NodeJS.ErrnoException).code;

            if (currentError instanceof RevisionConflict) {
                return reply(409, { conflict: true, error: currentError.message });
            }

            if (code === 'EEXIST') {
                return reply(409, {
                    error: 'File already exists or is being saved. Choose another name.',
                });
            }

            if (code) {
                return reply(400, { error: 'Cannot access this file or directory.' });
            }

            reply(422, {
                error:
                    currentError instanceof SyntaxError
                        ? 'Invalid JSON document.'
                        : (currentError as Error).message,
            });
        }
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    const address = server.address();

    if (! address || typeof address === 'string') {
        throw new Error('Could not bind to localhost.');
    }

    url = 'http://127.0.0.1:' + address.port;

    return {
        url,
        close: () => {
            server.close();
            folders?.cleanup();
        },
    };
}
