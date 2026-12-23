import assert from 'node:assert/strict';
import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createLibrary, decode } from '../src/server/library.ts';

const design = {
    format: 'penbend',
    version: 1,
    active: 'playground',
    canvases: [{ id: 'playground', name: 'Canvas 1', page: { nodes: [], tokens: {}, serial: 0 } }],
};

test('portable files, concurrent saves and path safety', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'penbend-doc-'));
    const library = createLibrary(directory);
    const saved = await library.save('Index.penbend', design, null);
    const stamp = await library.stamp(saved.path);
    assert.deepEqual((await library.open(saved.path)).document, design);
    assert.equal(await library.stamp(saved.path), stamp);
    await assert.rejects(library.save(saved.path, design, null));
    const updated = { ...design, canvases: [{ ...design.canvases[0], name: 'Home' }] };
    const results = await Promise.allSettled(
        ['Home', 'Conflict'].map((name) =>
            library.save(
                saved.path,
                { ...design, canvases: [{ ...design.canvases[0], name }] },
                saved.revision,
            ),
        ),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.notEqual(await library.stamp(saved.path), stamp);
    await symlink(join(directory, saved.path), join(directory, 'Alias.penbend'));
    await assert.rejects(library.stamp('Alias.penbend'));
    await writeFile(join(directory, saved.path), 'external edit');
    await assert.rejects(library.save(saved.path, updated, saved.revision));
    assert.equal(await readFile(join(directory, saved.path), 'utf8'), 'external edit');
    await symlink(tmpdir(), join(directory, 'link'));

    for (const name of [
        '../oops.penbend',
        'link/oops.penbend',
        'source.vue',
        '/tmp/oops.penbend',
    ]) {
        await assert.rejects(library.stamp(name));
        await assert.rejects(library.save(name, design, null));
    }

    assert.throws(() => decode({ ...design, version: 2 }));
    assert.throws(() => decode({ ...design, canvases: [] }));
    assert.throws(() => decode({ ...design, canvases: [...design.canvases, ...design.canvases] }));
});

test('local HTTP host requires matching origin and a per-launch token', async (context) => {
    const { launch } = await import('../src/server/server.ts');
    const directory = await mkdtemp(join(tmpdir(), 'penbend-http-'));
    await writeFile(join(directory, 'index.html'), 'token=__TOKEN__');
    const host = await launch({ dir: directory, dist: directory, projects: [], port: 0 });
    context.after(() => host.close());
    const html = await (await fetch(host.url)).text();
    const token = html.split('=')[1];
    assert.match(token, /^[a-f0-9]{64}$/);

    function post(
        action: string,
        body: object,
        secret = token,
        origin = host.url,
    ): Promise<Response> {
        return fetch(host.url + '/local/' + action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': secret, origin },
            body: JSON.stringify(body),
        });
    }

    const data = { path: 'Example.penbend', document: design, revision: null };

    for (const action of ['save', 'changes']) {
        assert.equal((await post(action, data, 'invalid')).status, 403);
        assert.equal((await post(action, data, token, 'https://other.invalid')).status, 403);
    }

    const saved = await post('save', data);
    assert.equal(saved.status, 200);
    const file = await saved.json();
    assert.equal((await post('save', data)).status, 409);

    const first = await (await post('changes', file)).json();
    assert.equal(typeof first.stamp, 'string');
    assert.deepEqual(Object.keys(first), ['stamp']);
    const poll = { ...file, stamp: first.stamp };
    assert.deepEqual(await (await post('changes', poll)).json(), first);

    const library = createLibrary(directory);
    const changed = { ...design, canvases: [{ ...design.canvases[0], name: 'Updated' }] };
    const next = await library.save(file.path, changed, file.revision);
    const latest = await (await post('changes', poll)).json();
    assert.deepEqual(latest.opened, { ...next, document: changed });
    assert.notEqual(latest.stamp, first.stamp);
    const stale = await post('save', { ...file, document: design });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).conflict, true);
    assert.equal((await fetch(host.url + '/Example.penbend')).status, 404);
    assert.equal((await fetch(host.url + '/vite-project')).status, 403);
});

test('localhost leads to the address of the editor, and other names stay closed', async (context) => {
    const { launch } = await import('../src/server/server.ts');
    const directory = await mkdtemp(join(tmpdir(), 'penbend-name-'));
    await writeFile(join(directory, 'index.html'), 'token=__TOKEN__');
    const host = await launch({ dir: directory, dist: directory, projects: [], port: 0 });
    context.after(() => host.close());
    const { port } = new URL(host.url);

    function visit(name: string, method = 'GET', path = '/?file=a'): Promise<[number, string?]> {
        return new Promise((done, fail) => {
            const headers = { Host: name + ':' + port };
            request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
                response.resume();
                done([response.statusCode!, response.headers.location]);
            })
                .on('error', fail)
                .end();
        });
    }

    assert.deepEqual(await visit('localhost'), [302, host.url + '/?file=a']);
    assert.deepEqual(await visit('localhost', 'GET', '//other.invalid'), [302, host.url + '/']);
    assert.deepEqual(await visit('localhost', 'POST'), [403, undefined]);
    assert.deepEqual(await visit('other.invalid'), [403, undefined]);
});

test('a preview frame has an origin of its own at each address', async (context) => {
    const { launch } = await import('../src/server/server.ts');
    const directory = await mkdtemp(join(tmpdir(), 'penbend-frame-'));
    await writeFile(join(directory, 'index.html'), 'token=__TOKEN__');
    const host = await launch({ dir: directory, dist: directory, projects: [], port: 0 });
    context.after(() => host.close());

    for (const path of ['/', '/users/7', '/local/open', '/index.html']) {
        const response = await fetch(host.url + path + '?penbend-frame');
        assert.equal(response.status, 200);
        assert.equal(
            response.headers.get('Content-Security-Policy'),
            'sandbox allow-scripts; frame-ancestors \'self\'',
        );
        assert.equal(response.headers.get('X-Frame-Options'), null);
        // The page must not give the token of the editor to a preview.
        assert.doesNotMatch(await response.text(), /token=/);
    }

    const shell = await fetch(host.url);
    assert.equal(shell.headers.get('X-Frame-Options'), 'DENY');
});

test('two source roots and a reviewed Vue edit stay independent', async (context) => {
    const { cp, rm } = await import('node:fs/promises');
    const { resolve } = await import('node:path');
    const { launch } = await import('../src/server/server.ts');
    const { viteProject } = await import('../src/frameworks/shared/vite.ts');
    const directory = await mkdtemp(join(tmpdir(), 'penbend-projects-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await writeFile(join(directory, 'index.html'), '__TOKEN__');
    const projects = [];

    for (const name of ['studio', 'reference']) {
        const path = join(directory, name);
        await cp('examples/vue/atlas', path, { recursive: true });
        await symlink(resolve('node_modules'), join(path, 'node_modules'), 'dir');
        await cp('tests/fixtures/Board.vue', join(path, 'src/pages/Board.vue'));
        const { id, root, css } = await viteProject(path);
        const config = join(directory, name + '.json');
        const writable = name === 'studio';
        await writeFile(config, JSON.stringify({ root, css, write: writable }));
        projects.push({ id, name, config, writable, root, css });
    }

    const server = await launch({ dir: directory, dist: directory, projects, port: 0 });
    context.after(() => server.close());
    const token = await (await fetch(server.url)).text();
    const headers = {
        origin: server.url,
        'X-CSRF-TOKEN': token,
        'Content-Type': 'application/json',
    };

    async function request(
        action: string,
        data?: object,
    ): Promise<{
        status: number;
        data: {
            name: string;
            error?: string;
            version: string;
            entry: { sites: { id: string }[] };
            fingerprint: string;
            revisions: (string | null)[];
        };
    }> {
        const response = await fetch(server.url + '/vite-' + action, {
            method: data ? 'POST' : 'GET',
            headers,
            body: JSON.stringify(data),
        });

        return { status: response.status, data: await response.json() };
    }

    for (const root of projects) {
        assert.equal((await request('project?id=' + root.id)).data.name, root.name);
    }

    const studio = projects[0];
    const config = await readFile(studio.config, 'utf8');
    const links = [{ name: 'widgets', root: projects[1].root, folder: 'src' }];
    const status = { id: studio.id, paths: ['linked/widgets/src/pages/Board.vue'] };

    await writeFile(studio.config, JSON.stringify({ ...JSON.parse(config), links }));
    const linked = await request('status', status);
    const reference = await request('status', {
        id: projects[1].id,
        paths: ['src/pages/Board.vue'],
    });
    assert.ok(reference.data.revisions[0]);
    assert.deepEqual(linked.data.revisions, reference.data.revisions);

    await writeFile(studio.config, config);
    assert.deepEqual((await request('status', status)).data.revisions, [null]);

    const target = { path: 'src/pages/Board.vue', id: projects[0].id };

    function read(root: string): Promise<string> {
        return readFile(join(directory, root, target.path), 'utf8');
    }

    const original = await read('studio');
    const preview = await request('preview', target);
    assert.equal(preview.status, 200, preview.data.error);
    const draft = {
        ...target,
        version: preview.data.version,
        edits: { [preview.data.entry.sites[0].id]: { title: 'Reviewed change' } },
    };
    const review = await request('review', draft);
    assert.equal(review.status, 200, review.data.error);
    assert.ok(review.data.fingerprint);
    assert.equal(await read('studio'), original);
    const approved = { ...draft, fingerprint: review.data.fingerprint };
    assert.equal((await request('apply', { ...approved, id: projects[1].id })).status, 403);
    const result = await request('apply', approved);
    assert.equal(result.status, 200, result.data.error);
    assert.match(await read('studio'), /Reviewed change/);
    assert.equal(await read('reference'), original);
});

test('file-scoped MCP requires explicit draft access and rejects stale versions', async () => {
    const { session } = await import('../src/mcp/local.ts');
    const directory = await mkdtemp(join(tmpdir(), 'penbend-mcp-'));
    const library = createLibrary(directory);
    await library.save('Draft.penbend', design, null);
    const file = join(directory, 'Draft.penbend');
    const readonly = session(file, false);
    const writer = session(file, true);
    assert.ok(! readonly.tools.some((tool) => tool.name === 'add_layer'));
    const { version } = await writer.call('get_basic_info', {});
    const args = { version, canvas: 'playground', kind: 'frame' };
    await assert.rejects(readonly.call('add_layer', args));
    await writer.call('add_layer', args);
    await assert.rejects(writer.call('add_layer', args));
    assert.equal((await library.open('Draft.penbend')).document.canvases[0].page.nodes.length, 1);
});
