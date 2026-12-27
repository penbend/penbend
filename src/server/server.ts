import { randomBytes } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, join } from 'node:path';

import { imageFolder, validImage } from '../core/images.ts';
import { type SourceLink, viteProject } from '../frameworks/shared/project.ts';
import { projectImage } from '../frameworks/shared/projectImages.ts';
import { agentServer } from './agentServer.ts';
import { agentsIn } from './agentWork.ts';
import { chooseFolder } from './folders.ts';
import { frame } from './frame.ts';
import { listImages, readImage, saveImage } from './images.ts';
import { createLibrary, limit, RevisionConflict } from './library.ts';
import { openTabs } from './openDesigns.ts';
import { command, createBuilder } from './projectCommand.ts';
import { sourceStatus } from './sourceStatus.ts';
import { namedWebImages, webImageFile, webImageFolder, webImages } from './webImages.ts';

import type { Connected, connections } from './connections.ts';

interface LocalRequest {
    folder?: string;
    path?: string | null;
    tab?: string;
    project?: string;
    used?: boolean;
    document?: unknown;
    name?: string;
    data?: string;
    revision?: string | null;
    stamp?: string;
    paths?: string[];
    id?: string;
    addresses?: string[];
}

interface Options {
    dir: string;
    dist: string;
    port: number;
    projects: Connected[];
    folders?: Awaited<ReturnType<typeof connections>>;
    cloud?: string;
    // The home folder of the person, with the private files of Penbend.
    home?: string;
}

const allowed = new Set([
    'outlines',
    'parts',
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
    'answer',
]);
const writes = new Set([
    'rule-apply',
    'theme',
    'apply',
    'batch',
    'restore',
    'recover',
    'create',
    'answer',
]);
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

export async function launch({
    dir: currentDirectory,
    dist,
    projects,
    folders,
    port,
    cloud,
    home,
}: Options): Promise<{ url: string; close: () => void }> {
    const root = await realpath(currentDirectory);
    const library = createLibrary(root);
    const images = join(root, imageFolder);
    const webFolder = webImageFolder(home);
    const builder = createBuilder();
    const tabs = openTabs(root, home);
    const agents = agentServer(
        root,
        () => ({
            project: tabs.project(),
            projects: projects
                .filter((connected) => connected.root)
                .map(({ id, name, root, css }) => ({ id, name, root, css })),
        }),
        home,
    );
    const token = randomBytes(32).toString('hex');
    const page = (await readFile(join(dist, 'index.html'), 'utf8')).replace('__TOKEN__', token);
    // The images of a project have an address that only this editor knows.
    const files = '/files/' + randomBytes(16).toString('hex') + '/';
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

        async function showImage(file: string): Promise<void> {
            const { headers, body } = await readImage(file);
            response.writeHead(200, headers);
            response.end(body);
        }

        try {
            const { pathname, search, searchParams } = new URL(request.url!, url);

            // Many people type this name. It is another origin, so continue at the only address.
            if (
                request.method === 'GET' &&
                request.headers.host === url.replace(/.*:/, 'localhost:')
            ) {
                response.writeHead(302, { Location: url + pathname + search });

                return response.end();
            }

            const isAgent = pathname === '/mcp';
            const origins = [url, ...(isAgent ? [url.replace('127.0.0.1', 'localhost')] : [])];

            if (
                ! origins.includes('http://' + request.headers.host) ||
                (request.headers.origin && request.headers.origin !== url)
            ) {
                return reply(403);
            }

            // An agent has no token. A website cannot come here, because its origin is another one.
            if (isAgent) {
                const session = [request.headers['mcp-session-id']].flat()[0];

                if (request.method === 'DELETE') {
                    agents.end(session ?? '');

                    return reply(200);
                }

                if (request.method !== 'POST') {
                    response.setHeader('Allow', 'POST, DELETE');

                    return reply(405);
                }

                if (! request.headers['content-type']?.startsWith('application/json')) {
                    return reply(415);
                }

                const message = await body(request).catch(() => undefined);

                if (message === undefined) {
                    const error = { code: -32700, message: 'Invalid JSON.' };

                    return reply(400, { jsonrpc: '2.0', id: null, error });
                }

                const answer = await agents.answer(message, session);
                response.setHeader('Mcp-Session-Id', answer.session);

                if (! answer.reply) {
                    response.writeHead(202);

                    return response.end();
                }

                return reply(answer.reply.id === null ? 400 : 200, answer.reply);
            }

            if (request.method === 'GET' && searchParams.has('penbend-frame')) {
                response.removeHeader('X-Frame-Options');
                response.writeHead(200, frame.headers);

                return response.end(frame.body);
            }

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

            // An image element cannot send the token. The name has a part of the hash instead.
            if (request.method === 'GET' && pathname.startsWith('/images/')) {
                const name = pathname.slice(8);

                return validImage(name) ? await showImage(join(images, name)) : reply(404);
            }

            if (request.method === 'GET' && pathname.startsWith(files)) {
                const [id, ...path] = pathname
                    .slice(files.length)
                    .split('/')
                    .map(decodeURIComponent);
                const folder = projects.find((connected) => connected.id === id)?.root;
                const image =
                    id === 'web'
                        ? await webImageFile(webFolder, path.join('/'))
                        : folder && (await projectImage(folder, path.join('/')));

                return image ? await showImage(image) : reply(404);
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
                await update.update({ ...data, path: data.path ?? undefined });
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

            if (! get && pathname === '/local/folder' && folders) {
                const controller = new AbortController();
                response.on('close', () => controller.abort());

                return reply(200, { path: await chooseFolder({ signal: controller.signal }) });
            }

            // Each tab tells which design it has, and hears where the agents work.
            if (! get && pathname === '/local/live') {
                await tabs.show(
                    String(data.tab),
                    data.path ?? null,
                    data.used === true,
                    data.project,
                );

                return reply(200, { agents: await agentsIn(root, home) });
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

            if (! get && pathname === '/local/image') {
                return reply(200, { image: await saveImage(images, data.name!, data.data!) });
            }

            if (! get && pathname === '/local/web-images') {
                return reply(200, { images: await webImages(webFolder, data.addresses ?? []) });
            }

            if (! get && pathname === '/local/images') {
                if (data.id && data.folder !== undefined) {
                    await folders?.imageFolder(data.id, data.folder);
                }

                const project = projects.find((connected) => connected.id === data.id);

                return reply(200, {
                    ...(await listImages(images, project?.root)),
                    websites: project?.root ? await namedWebImages(webFolder, project.root) : [],
                    address: files + data.id + '/',
                });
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

            // Only a host names its folders, never the browser.
            const input = { ...data, action, host: undefined };
            // Reviews and writes always run in a new process.
            const result = ['index', 'preview', 'outlines', 'parts'].includes(action)
                ? await builder.build(input, project.config, project.root ?? root)
                : await command(input, project.config);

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
            builder.close();
            tabs.close();
            agents.close();
            folders?.cleanup();
        },
    };
}
