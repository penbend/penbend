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
import { command } from '../src/server/projectCommand.ts';

test('launch from a checkout, restart and reattach a moved project without breaking design IDs', async (context) => {
    const home = await mkdtemp(join(tmpdir(), 'penbend-home-'));
    context.after(() => rm(home, { force: true, recursive: true, maxRetries: 20, retryDelay: 50 }));
    const directory = join(home, 'shop');
    await mkdir(join(directory, 'src/pages'), { recursive: true });
    await writeFile(
        join(directory, 'vite.config.ts'),
        'throw Error("do not execute during discovery")',
    );
    await writeFile(
        join(directory, 'package.json'),
        '{"dependencies":{"react":"^19","tailwindcss":"^4"}}',
    );
    await writeFile(join(directory, 'src/main.tsx'), 'import \'./brand.css\'');
    await writeFile(join(directory, 'src/brand.css'), ':root { --ink: #123; }');
    await writeFile(
        join(directory, 'src/pages/Home.tsx'),
        'export default function Home(){return <h1>Home</h1>}',
    );
    await writeFile(
        join(directory, 'src/pages/Home.test.tsx'),
        'export default function ShouldSkip(){}',
    );
    await writeFile(join(directory, 'src/Button.jsx'), 'export const Button = () => <button/>');
    const project = await viteProject(directory);
    const catalog = await indexProject(project);
    assert.deepEqual(
        catalog.entries.map((entry) => [entry.name, entry.type]),
        [
            ['brand.css', 'css'],
            ['Button.jsx', 'component'],
            ['Home.tsx', 'page'],
        ],
    );
    await assert.rejects(buildPreview(project, 'src/pages/Home.test.tsx'), /Invalid project path/);
    const page = empty();
    await projectTool(
        { root: directory },
        'insert_component',
        { token: '', path: 'shop/src/Button.jsx' },
        page,
    );
    assert.equal(page.nodes[0].name, 'Button');
    assert.throws(() => exportVue(page), /React preview/);
    const first = await connections(home, [], directory, home);
    const { id, css, stack } = first.projects[0];
    assert.equal(css, 'src/brand.css');
    assert.equal(stack, 'React · Tailwind CSS');
    first.cleanup();
    const named = await connections(home, [{ dir: directory }], home, home);
    assert.equal(named.projects.length, 1);
    named.cleanup();
    const restored = await connections(home, [], home, home);
    assert.equal(restored.projects[0].id, id);
    restored.cleanup();
    const moved = join(home, 'new-shop');
    await rename(directory, moved);
    const reconnect = await connections(home, [], moved, home);
    assert.deepEqual(
        reconnect.missing().map((project) => project.id),
        [id],
    );
    await assert.rejects(reconnect.update({ path: '../new-shop', replace: id }));
    await reconnect.update({ path: '~/new-shop', replace: id });
    assert.equal(reconnect.missing().length, 0);
    reconnect.cleanup();
    const reopened = await connections(home, [], moved, home);
    const source = reopened.projects[0];
    const index = await command({ action: 'index' }, source.config);
    assert.equal(index.id, id);
    assert.equal(index.patchOnly, undefined);
    assert.ok(
        (index.entries as { path: string }[]).some((file) => file.path === 'shop/src/Button.jsx'),
    );
    await reopened.update({ forget: id });
    reopened.cleanup();
    const forgotten = await connections(home, [], home, home);
    assert.equal(forgotten.projects.length, 1);
    assert.ok(forgotten.projects[0].example);
    forgotten.cleanup();
});

test('a folder without a Vite config says what it is, also where Penbend starts', async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'penbend-folder-'));
    t.after(() => rm(home, { force: true, recursive: true, maxRetries: 20, retryDelay: 50 }));

    async function folder(name: string, files: Record<string, string>): Promise<string> {
        for (const [path, text] of Object.entries(files)) {
            await mkdir(join(home, name, path, '..'), { recursive: true });
            await writeFile(join(home, name, path), text);
        }

        return join(home, name);
    }

    const next = await folder('next', { 'package.json': '{"dependencies":{"next":"^16"}}' });
    const nuxt = await folder('nuxt', { 'package.json': '{"devDependencies":{"nuxt":"^4"}}' });
    const monorepo = await folder('monorepo', {
        'package.json': '{"workspaces":["apps/*"],"dependencies":{"next":"^16"}}',
        'node_modules/tool/vite.config.js': '',
        'apps/web/vite.config.ts': '',
        'apps/admin/vite.config.mjs': '',
        'apps/docs/package.json': '{}',
    });
    const other = await folder('other', { 'package.json': '{}' });
    const plain = await folder('plain', { 'notes.txt': '' });
    const reasons = {
        [next]: 'This folder uses Next.js. Penbend needs a Vite config.',
        [nuxt]: 'This folder uses Nuxt. Penbend needs a Vite config.',
        [monorepo]:
            'This folder has no Vite config. Choose the folder of one app, such as apps/admin or apps/web.',
        [other]: 'This folder has no Vite config. Choose the folder of a Vite project.',
        [plain]: 'This folder has no Vite config. Choose the folder of a Vite project.',
    };

    for (const [directory, message] of Object.entries(reasons)) {
        await assert.rejects(viteProject(directory), { message });
        const started = await connections(home, [], directory, home);
        // A person can start Penbend in any folder. Only a project has something to explain.
        assert.equal(started.problem(), directory === plain ? undefined : message);
        started.cleanup();
    }
});

test('React prop discovery accepts primitive fields and literal defaults without evaluating expressions', () => {
    assert.deepEqual(
        reactComponent(
            'export default ({label="Next", value=2, active=false, handler=run()}) => <div/>',
        )?.fields.map((field) => field.initial),
        ['Next', 2, false],
    );
    const entry = reactComponent(
        'interface Props {label: string; selected?: boolean; rows: number; onClick: () => void} export function Card(props: Props){return <div/>}',
    );
    assert.equal(entry?.name, 'Card');
    assert.deepEqual(
        entry?.fields.map((field) => [field.key, field.kind, field.required]),
        [
            ['label', 'string', true],
            ['selected', 'boolean', false],
            ['rows', 'number', true],
        ],
    );
    assert.equal(reactComponent('export function A(){}; export function B(){}'), undefined);
});
