import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { empty } from '../src/core/model.ts';
import { reactComponent } from '../src/frameworks/react/inspect.ts';
import { buildPreview, indexProject, viteProject } from '../src/frameworks/shared/vite.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';
import { projectTool } from '../src/mcp/project.ts';
import { connections } from '../src/server/connections.ts';
import { command } from '../src/server/server.ts';

test('launch from a checkout, restart read-only and reattach a moved project without breaking design IDs', async t => {
    const home = await mkdtemp(join(tmpdir(), 'penbend-home-'));
    t.after(() => rm(home, { force: true, recursive: true }));
    const dir = join(home, 'shop');
    await mkdir(join(dir, 'src/pages'), { recursive: true });
    await writeFile(join(dir, 'vite.config.ts'), 'throw Error("do not execute during discovery")');
    await writeFile(join(dir, 'package.json'), '{"dependencies":{"react":"^19","tailwindcss":"^4"}}');
    await writeFile(join(dir, 'src/main.tsx'), 'import \'./brand.css\'');
    await writeFile(join(dir, 'src/brand.css'), ':root { --ink: #123; }');
    await writeFile(join(dir, 'src/pages/Home.tsx'), 'export default function Home(){return <h1>Home</h1>}');
    await writeFile(join(dir, 'src/pages/Home.test.tsx'), 'export default function ShouldSkip(){}');
    await writeFile(join(dir, 'src/Button.jsx'), 'export const Button = () => <button/>');
    const project = await viteProject(dir);
    const catalog = await indexProject(project);
    assert.deepEqual(catalog.entries.map(f => [f.name, f.type]), [
        ['brand.css', 'css'], ['Button.jsx', 'component'], ['Home.tsx', 'page'],
    ]);
    await assert.rejects(buildPreview(project, 'src/Button.jsx', { stylesheet: '' }), /React supports/);
    const page = empty();
    await projectTool({ root: dir }, 'insert_component', { token: '', path: 'shop/src/Button.jsx' }, page);
    assert.equal(page.nodes[0].name, 'Button');
    assert.throws(() => exportVue(page), /React preview/);
    const first = await connections(home, [], dir, home);
    const { id, css, stack } = first.projects[0];
    assert.equal(css, 'src/brand.css');
    assert.equal(stack, 'React · Tailwind CSS');
    assert.equal(first.projects[0].writable, false);
    first.cleanup();
    const enabled = await connections(home, [{ dir, writable: true }], home, home);
    assert.equal(enabled.projects.length, 1);
    assert.equal(enabled.projects[0].writable, true);
    enabled.cleanup();
    const restored = await connections(home, [], home, home);
    assert.equal(restored.projects[0].id, id);
    assert.equal(restored.projects[0].writable, false);
    restored.cleanup();
    const moved = join(home, 'new-shop');
    await rename(dir, moved);
    const reconnect = await connections(home, [], moved, home);
    assert.deepEqual(reconnect.missing().map(s => s.id), [id]);
    await assert.rejects(reconnect.update({ path: '../new-shop', replace: id }));
    await reconnect.update({ path: '~/new-shop', replace: id });
    assert.equal(reconnect.missing().length, 0);
    reconnect.cleanup();
    const reopened = await connections(home, [], moved, home);
    const source = reopened.projects[0];
    const index = await command({ action: 'index' }, source.config);
    assert.equal(index.id, id);
    assert.equal(index.writable, false);
    assert.ok((index.entries as {path: string}[]).some(e => e.path === 'shop/src/Button.jsx'));
    await reopened.update({ forget: id });
    reopened.cleanup();
    const forgotten = await connections(home, [], home, home);
    assert.equal(forgotten.projects.length, 1);
    assert.ok(forgotten.projects[0].example);
    forgotten.cleanup();
});

test('React prop discovery accepts primitive fields and literal defaults without evaluating expressions', () => {
    assert.deepEqual(reactComponent('export default ({label="Next", value=2, active=false, handler=run()}) => <div/>')?.fields.map(f => f.initial),
        ['Next', 2, false]);
    const entry = reactComponent('interface Props {label: string; selected?: boolean; rows: number; onClick: () => void} export function Card(props: Props){return <div/>}');
    assert.equal(entry?.name, 'Card');
    assert.deepEqual(entry?.fields.map(f => [f.key, f.kind, f.required]),
        [['label', 'string', true], ['selected', 'boolean', false], ['rows', 'number', true]]);
    assert.equal(reactComponent('export function A(){}; export function B(){}'), undefined);
});
