import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { session } from '../src/mcp/local.ts';
import { createLibrary } from '../src/server/library.ts';
import { launch } from '../src/server/server.ts';

import type { LocalAgent } from '../src/core/agentWork.ts';

const design = {
    format: 'penbend',
    version: 1,
    active: 'playground',
    canvases: [{ id: 'playground', name: 'Canvas 1', page: { nodes: [], tokens: {}, serial: 0 } }],
};
const layer = { canvas: 'playground', kind: 'frame' };

interface Folder {
    folder: string;
    library: ReturnType<typeof createLibrary>;
    // What a tab tells the server each second. Without a path, the tab has no design.
    tab: (tab: string, path: string | null, used?: boolean) => Promise<LocalAgent[]>;
    agent: (target?: string, writable?: boolean) => ReturnType<typeof session>;
    layers: (path: string) => Promise<number>;
}

async function start(t: TestContext): Promise<Folder> {
    const home = await mkdtemp(join(tmpdir(), 'penbend-agents-'));
    t.after(() => rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const folder = join(home, 'Designs');
    await mkdir(join(folder, 'Shop'), { recursive: true });
    await writeFile(join(home, 'index.html'), 'token=__TOKEN__');
    const library = createLibrary(folder);

    // Two empty designs have the same contents, so also the same version.
    for (const path of ['Login.penbend', 'Home.penbend', 'Shop/Cart.penbend']) {
        await library.save(path, design, null);
    }

    const host = await launch({ dir: folder, dist: home, projects: [], port: 0, home });
    t.after(() => host.close());
    const token = (await (await fetch(host.url)).text()).split('=')[1];

    return {
        folder,
        library,
        async tab(tab, path, used = false) {
            const response = await fetch(host.url + '/local/live', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': token,
                    origin: host.url,
                },
                body: JSON.stringify({ tab, path, used }),
            });
            assert.equal(response.status, 200);

            return (await response.json()).agents;
        },
        agent: (target = folder, writable = true) => session(target, writable, undefined, home),
        layers: async (path) => (await library.open(path)).document.canvases[0].page.nodes.length,
    };
}

test('an agent works in the open design, and stays there when the person opens another one', async (t) => {
    const { tab, agent, layers } = await start(t);
    const { call } = agent();
    await tab('one', 'Login.penbend', true);
    const login = await call('get_basic_info', {});
    assert.equal(login.file, 'Login.penbend');
    assert.deepEqual([login.open, login.note], [true, undefined]);

    await tab('one', 'Home.penbend');
    assert.equal((await call('get_basic_info', {})).file, 'Home.penbend');
    assert.equal((await call('get_basic_info', {})).version, login.version);

    // Without the name of the design, an edit could arrive in the other one.
    await assert.rejects(
        call('add_layer', { ...layer, version: login.version }),
        /arguments\.file/,
    );
    await call('add_layer', { ...layer, version: login.version, file: login.file });
    assert.deepEqual([await layers('Login.penbend'), await layers('Home.penbend')], [1, 0]);
});

test('a person can name another design than the open one', async (t) => {
    const { tab, agent } = await start(t);
    const { call } = agent();
    await tab('one', 'Login.penbend', true);
    const { designs, open } = await call('list_designs', {});
    assert.deepEqual((designs as { file: string }[]).map(({ file }) => file).sort(), [
        'Home.penbend',
        'Login.penbend',
        'Shop/Cart.penbend',
    ]);
    assert.equal(open, 'Login.penbend');
    const cart = await call('get_basic_info', { file: 'Shop/Cart.penbend' });
    assert.equal(cart.file, 'Shop/Cart.penbend');
    await assert.rejects(call('get_basic_info', { file: 'Missing.penbend' }), /list_designs/);
    await assert.rejects(call('get_basic_info', { file: '../index.html' }));
});

test('the last used tab decides which design is open', async (t) => {
    const { tab, agent } = await start(t);
    const { call } = agent();

    async function open(): Promise<unknown> {
        return (await call('get_basic_info', {})).file;
    }

    await tab('one', 'Login.penbend', true);
    await tab('two', 'Home.penbend', true);
    await tab('one', 'Login.penbend');
    assert.equal(await open(), 'Home.penbend');
    await tab('one', 'Login.penbend', true);
    assert.equal(await open(), 'Login.penbend');
    // The person closes the tab.
    await tab('one', null);
    assert.equal(await open(), 'Home.penbend');
});

test('an agent never takes another design when the open one is not saved, or when none is open', async (t) => {
    const { tab, agent } = await start(t);
    const { call } = agent();
    await assert.rejects(call('get_basic_info', {}), /No design is open.*Home\.penbend/);
    await tab('one', 'Login.penbend', true);
    await tab('two', '', true);
    await assert.rejects(call('get_basic_info', {}), /not saved/);
    // The agent can still use a design that the person names.
    assert.equal((await call('get_basic_info', { file: 'Home.penbend' })).file, 'Home.penbend');
});

test('a server for one design cannot reach the other ones', async (t) => {
    const { folder, tab, agent, layers } = await start(t);
    const { call, tools } = agent(join(folder, 'Login.penbend'));
    await tab('one', 'Home.penbend', true);
    const { version, file } = await call('get_basic_info', {});
    assert.equal(file, 'Login.penbend');
    await assert.rejects(call('get_basic_info', { file: 'Home.penbend' }), /only.*Login\.penbend/);
    // It does not even hear the names of the other designs.
    assert.deepEqual(await call('list_designs', {}), {
        designs: [{ file: 'Login.penbend' }],
        open: null,
    });
    const info = await call('get_basic_info', {});
    assert.equal(info.open, false);
    assert.match(String(info.note), /another design open/);
    assert.doesNotMatch(JSON.stringify(info), /Home/);
    // An agent that does not know about more designs keeps working.
    await call('add_layer', { ...layer, version });
    assert.equal(await layers('Login.penbend'), 1);
    assert.ok(tools.every((tool) => ! tool.inputSchema.required!.includes('file')));
});

test('an agent for the folder cannot edit until the person allows it', async (t) => {
    const { folder, agent } = await start(t);
    const { tools, call } = agent(folder, false);
    assert.ok(! tools.some((tool) => tool.name === 'add_layer'));
    await assert.rejects(call('add_layer', { ...layer, version: 1, file: 'Login.penbend' }));
});

test('the editor knows where an agent works and which layers it changed', async (t) => {
    const { folder, tab, agent } = await start(t);
    assert.deepEqual(await tab('one', 'Login.penbend', true), []);
    const { call } = agent();
    const { version, file } = await call('get_basic_info', {});
    const [reading] = await tab('one', 'Login.penbend');
    assert.deepEqual([reading.file, reading.changes], ['Login.penbend', []]);

    const edit = await call('apply_batch', {
        file,
        version,
        canvas: 'playground',
        operations: [
            { tool: 'add_layer', args: { kind: 'frame' } },
            { tool: 'write_html', args: { html: '<p>One</p><p>Two</p>', parent: '$0' } },
        ],
    });
    await call('get_tree_summary', { file, canvas: 'playground' });
    const [working] = await tab('one', 'Login.penbend');
    assert.equal(working.canvas, 'playground');
    assert.deepEqual(
        working.changes.map(({ canvas, layers }) => ({ canvas, layers })),
        [{ canvas: 'playground', layers: ['layer1', 'layer2', 'layer3'] }],
    );

    await call('set_agent_focus', { file, canvas: 'playground', id: 'layer2' });
    assert.deepEqual((await tab('one', 'Login.penbend'))[0].changes.at(-1)!.layers, ['layer2']);
    await call('finish_working', { file });
    assert.deepEqual(await tab('one', 'Login.penbend'), []);

    // A server for one design in a subfolder also shows its work.
    const single = agent(join(folder, 'Shop/Cart.penbend'));
    await single.call('get_basic_info', {});
    assert.equal((await tab('one', 'Login.penbend'))[0].file, 'Shop/Cart.penbend');
    assert.ok(edit.version);
});

test('the tools of an agent also work when the editor cannot hear about them', async (t) => {
    const { folder, layers } = await start(t);
    // A file in the place of the private folder.
    const { call } = session(folder, true, undefined, join(folder, 'Login.penbend'));
    const { version, file } = await call('get_basic_info', { file: 'Home.penbend' });
    await call('add_layer', { ...layer, version, file });
    assert.equal(await layers('Home.penbend'), 1);
});
