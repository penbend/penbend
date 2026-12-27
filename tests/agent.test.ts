import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { viteProject } from '../src/frameworks/shared/project.ts';
import { createLibrary } from '../src/server/library.ts';
import { launch } from '../src/server/server.ts';

const design = {
    format: 'penbend',
    version: 1,
    active: 'playground',
    canvases: [{ id: 'playground', name: 'Canvas 1', page: { nodes: [], tokens: {}, serial: 0 } }],
};
const layer = { canvas: 'playground', kind: 'frame' };

interface Reply {
    status: number;
    session?: string;
    // The result of a tool, or the text of its error.
    result?: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- Each method has its own result.
    error?: string;
}

interface Host {
    url: string;
    home: string;
    projects: { id: string; name: string }[];
    // A message from an agent, as Claude Code sends it.
    send: (method: string, params?: object, options?: { session?: string }) => Promise<Reply>;
    call: (name: string, input?: object, session?: string) => Promise<Reply>;
    // What a tab of the editor tells: its design and its project.
    open: (path: string, project?: string) => Promise<void>;
    restart: () => Promise<Host>;
}

async function start(t: TestContext): Promise<Host> {
    const home = await realpath(await mkdtemp(join(tmpdir(), 'penbend-agent-')));
    t.after(() => rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const dir = join(home, 'Designs');
    await mkdir(dir);

    for (const name of ['atlas', 'shop']) {
        await cp('examples/vue/atlas', join(home, name), { recursive: true });
        await symlink(resolve('node_modules'), join(home, name, 'node_modules'), 'dir');
    }

    await writeFile(join(home, 'index.html'), 'token=__TOKEN__');

    for (const name of ['Login.penbend', 'Home.penbend']) {
        await createLibrary(dir).save(name, design, null);
    }

    const projects = await Promise.all(
        ['atlas', 'shop'].map(async (folder) => {
            const { root, id, name, css } = await viteProject(join(home, folder));

            return { id, name, root, css, writable: false, config: join(home, 'none.json') };
        }),
    );

    async function run(port: number): Promise<Host> {
        const host = await launch({
            dir,
            dist: home,
            port,
            home,
            projects,
        });
        t.after(() => host.close());
        const token = (await (await fetch(host.url)).text()).split('=')[1];

        async function local(action: string, data: object): Promise<object> {
            const response = await fetch(host.url + '/local/' + action, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': token,
                    origin: host.url,
                },
                body: JSON.stringify(data),
            });
            assert.equal(response.status, 200);

            return response.json();
        }

        async function send(
            method: string,
            params: object = {},
            { session }: { session?: string } = {},
        ): Promise<Reply> {
            const response = await fetch(host.url + '/mcp', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/event-stream',
                    ...(session ? { 'Mcp-Session-Id': session } : {}),
                },
                body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
            });
            const data = await response.json();
            assert.equal(data.id, 7);

            return {
                status: response.status,
                session: response.headers.get('mcp-session-id') ?? undefined,
                result: data.result,
                error: data.error?.message,
            };
        }

        return {
            url: host.url,
            home,
            projects,
            send,
            async call(tool, input = {}, session) {
                const reply = await send(
                    'tools/call',
                    { name: tool, arguments: input },
                    { session },
                );
                const text = reply.result.content[0].text;

                return reply.result.isError
                    ? { ...reply, error: text }
                    : { ...reply, result: JSON.parse(text) };
            },
            open: async (path, project) =>
                void (await local('live', { tab: 'one', path, project, used: true })),
            async restart() {
                await host.close();

                return run(Number(new URL(host.url).port));
            },
        };
    }

    return run(0);
}

test('an agent needs only the address of the editor', async (t) => {
    const { send, call, open } = await start(t);
    const { status, session, result } = await send('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
    });
    assert.equal(status, 200);
    assert.equal(result.serverInfo.name, 'penbend');
    assert.match(result.instructions, /get_basic_info/);
    assert.ok(session);
    await open('Login.penbend');
    const info = await call('get_basic_info', {}, session);
    assert.equal(info.result.file, 'Login.penbend');
});

test('an agent can read and change each design, without a choice of the person', async (t) => {
    const { send, call } = await start(t);
    const { session } = await send('initialize');
    const { result } = await send('tools/list', {}, { session });
    const names = result.tools.map((tool: { name: string }) => tool.name);
    assert.ok(names.includes('add_layer') && names.includes('get_project_source'));

    for (const file of ['Login.penbend', 'Home.penbend']) {
        const { version } = (await call('get_basic_info', { file }, session)).result;
        const { result } = await call('add_layer', { ...layer, file, version }, session);
        assert.equal(result.id, 'layer1');
    }
});

test('an agent uses the project that the person has open, or another one that it names', async (t) => {
    const { call, open, projects } = await start(t);
    const file = 'Login.penbend';
    const list = { file, query: 'SessionCard' };
    const [atlas, shop] = projects;

    async function listed(input: object): Promise<[string, string, string[]]> {
        const { project, entries, projects } = (await call('list_project_entries', input)).result;

        return [project, entries[0].path, projects];
    }

    const names = [atlas.name, shop.name];
    assert.deepEqual(await listed(list), [
        atlas.name,
        'atlas/src/components/SessionCard.vue',
        names,
    ]);
    await open(file, shop.id);
    assert.deepEqual(await listed(list), [shop.name, 'shop/src/components/SessionCard.vue', names]);
    assert.equal((await listed({ ...list, project: atlas.name }))[0], atlas.name);
    assert.match(
        (await call('list_project_entries', { ...list, project: 'Missing' })).error!,
        /atlas, shop/,
    );

    // A path already has the name of its project.
    for (const { name } of projects) {
        const path = name + '/src/components/SessionCard.vue';
        assert.match(
            (await call('get_project_source', { file, path })).result.source,
            /<template>/,
        );
        const { version } = (await call('get_basic_info', { file })).result;
        const input = { file, version, canvas: 'playground', path };
        assert.equal((await call('insert_component', input)).result.path, path);
    }
});

test('an agent stays connected after a restart of the editor', async (t) => {
    const first = await start(t);
    const { session } = await first.send('initialize');
    const second = await first.restart();
    assert.equal(second.url, first.url);
    const { version, file } = (
        await second.call('get_basic_info', { file: 'Login.penbend' }, session)
    ).result;
    const { result } = await second.call('add_layer', { ...layer, version, file }, session);
    assert.equal(result.id, 'layer1');
});

test('edits of two agents at the same time do not replace each other', async (t) => {
    const { send, call } = await start(t);
    const file = 'Login.penbend';
    const sessions = [await send('initialize'), await send('initialize')].map(
        (item) => item.session!,
    );
    assert.notEqual(sessions[0], sessions[1]);
    const { version } = (await call('get_basic_info', { file }, sessions[0])).result;
    const replies = await Promise.all(
        sessions.map((session) => call('add_layer', { ...layer, version, file }, session)),
    );
    assert.equal(replies.filter((reply) => reply.result.id).length, 1);
    assert.match(replies.find((reply) => reply.error)!.error!, /File changed/);
});

test('the tools of an agent come back after their program stopped', async (t) => {
    const { send, call, home } = await start(t);
    const { session } = await send('initialize');
    const file = 'Login.penbend';
    await call('get_basic_info', { file }, session);
    // Each program has a file with its process ID.
    const names = await readdir(join(home, '.penbend/agents'));
    const pid = Number(names.find((name) => name.startsWith('agent_'))!.split('_')[1]);
    assert.notEqual(pid, process.pid);
    process.kill(pid, 'SIGKILL');
    await new Promise((done) => setTimeout(done, 300));
    assert.equal((await call('get_basic_info', { file }, session)).result.file, file);
});

test('a website cannot use the address, and other requests get a clear answer', async (t) => {
    const { url } = await start(t);
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    // Unlike fetch, this can send another host, as a page with a changed address would do.
    function status(method: string, headers: object, text = body): Promise<number> {
        return new Promise((done, fail) => {
            const { port } = new URL(url);
            const sent = httpRequest(
                { host: '127.0.0.1', port, path: '/mcp', method, headers: { ...headers } },
                (response) => {
                    response.resume();
                    done(response.statusCode!);
                },
            );
            sent.on('error', fail);
            sent.end(method === 'POST' ? text : undefined);
        });
    }

    const json = { 'Content-Type': 'application/json' };
    const { port } = new URL(url);
    assert.equal(await status('POST', { ...json, Origin: 'https://example.com' }), 403);
    assert.equal(await status('POST', { ...json, Host: 'example.com:' + port }), 403);
    assert.equal(await status('POST', { 'Content-Type': 'text/plain' }), 415);
    assert.equal(await status('POST', json, 'not json'), 400);
    assert.equal(await status('GET', {}), 405);
    assert.equal(await status('POST', { ...json, Host: 'localhost:' + port }), 200);
    const notification = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(await status('POST', json, notification), 202);
    assert.equal(await status('DELETE', { 'Mcp-Session-Id': 'unknown' }), 200);
});

test('the program for one design works without an editor', async (t) => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'penbend-agent-')));
    t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await createLibrary(directory).save('My draft.penbend', design, null);
    const input = [
        { method: 'tools/list' },
        { method: 'tools/call', params: { name: 'get_basic_info' } },
    ]
        .map((message, id) => JSON.stringify({ id, ...message }))
        .join('\n');

    function ask(...flags: string[]): { tools: { name: string }[]; content: { text: string }[] }[] {
        const file = join(directory, 'My draft.penbend');
        const { stdout, stderr } = spawnSync(
            process.execPath,
            ['src/mcp/local.ts', file, ...flags],
            { input, encoding: 'utf8', env: { ...process.env, HOME: directory } },
        );
        assert.equal(stderr, '');

        return stdout
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line).result);
    }

    const [reading, basics] = ask();
    assert.equal(JSON.parse(basics.content[0].text).file, 'My draft.penbend');
    assert.ok(! reading.tools.some((tool) => tool.name === 'add_layer'));
    assert.ok(ask('--edit')[0].tools.some((tool) => tool.name === 'add_layer'));
    assert.ok(ask('--project', directory)[0].tools.length > reading.tools.length);
});
