import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

import { agentConfig } from '../src/editor/local/agent.ts';
import { nodePath } from '../src/server/agentServer.ts';
import { createLibrary } from '../src/server/library.ts';
import { launch } from '../src/server/server.ts';

const design = {
    format: 'penbend',
    version: 1,
    active: 'playground',
    canvases: [{ id: 'playground', name: 'Canvas 1', page: { nodes: [], tokens: {}, serial: 0 } }],
};

interface Answer {
    tools: { name: string }[];
    content: { text: string }[];
}

// Start the server as an agent does, and read its answers.
function ask(config: string, requests: object[]): Answer[] {
    const { command, args } = JSON.parse(config).mcpServers.penbend;
    const input = requests.map((request, id) => JSON.stringify({ id, ...request })).join('\n');
    const { stdout, stderr } = spawnSync(command, args, { input, encoding: 'utf8' });
    assert.equal(stderr, '');

    return stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).result);
}

test('the configuration for an agent starts a server for the open design', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'penbend-agent-'));
    t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await writeFile(join(directory, 'index.html'), 'token=__TOKEN__');
    await createLibrary(directory).save('My draft.penbend', design, null);
    const host = await launch({ dir: directory, dist: directory, projects: [], port: 0 });
    t.after(() => host.close());
    const token = (await (await fetch(host.url)).text()).split('=')[1];
    const response = await fetch(host.url + '/local/info', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': token,
            origin: host.url,
        },
        body: '{}',
    });
    const { mcp, root } = await response.json();
    const file = root + '/My draft.penbend';
    const requests = [
        { method: 'tools/list' },
        { method: 'tools/call', params: { name: 'get_basic_info' } },
    ];

    const [reading, basics] = ask(agentConfig(mcp, { target: file, edit: false }), requests);
    assert.equal(JSON.parse(basics.content[0].text).file, 'My draft.penbend');
    const names = reading.tools.map((tool) => tool.name);
    assert.ok(! names.includes('add_layer'));

    const [editing] = ask(agentConfig(mcp, { target: file, edit: true }), requests);
    assert.ok(editing.tools.some((tool) => tool.name === 'add_layer'));
    assert.ok(editing.tools.length > names.length);

    // Without a design, the agent can use each design in the folder.
    const inFolder = [
        {
            method: 'tools/call',
            params: { name: 'get_basic_info', arguments: { file: 'My draft.penbend' } },
        },
    ];
    const [named] = ask(agentConfig(mcp, { target: root, edit: false }), inFolder);
    assert.equal(JSON.parse(named.content[0].text).file, 'My draft.penbend');

    const project = { target: file, edit: false, project: directory };
    const [connected] = ask(agentConfig(mcp, project), requests);
    assert.ok(connected.tools.length > names.length);
});

test('an agent starts Node from an address that stays the same after an update of Node', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'penbend-node-'));
    t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const program = await realpath(process.execPath);
    const link = join(directory, 'node');
    await symlink(program, link);
    const path = [join(directory, 'missing'), directory].join(delimiter);
    assert.equal(await nodePath(program, path), link);
    assert.equal(await nodePath(program, join(directory, 'missing')), program);
});
