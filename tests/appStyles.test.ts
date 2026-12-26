import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { empty, themeKey } from '../src/core/model.ts';
import { targets } from '../src/frameworks/shared/nested.ts';
import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { projectTool } from '../src/mcp/project.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';
import { command } from '../src/server/projectCommand.ts';
import { files, twoApps } from './support/twoApps.ts';

test('the server lists the apps and builds a component with the styles of one', async (t) => {
    const { config, root } = await twoApps(t);
    const { id, css } = await viteProject(root);
    assert.equal(css, undefined, 'this project has no single stylesheet');
    const index = await command({ action: 'index' }, config);
    assert.deepEqual(
        (index.apps as { name: string; css: string }[]).map((app) => [app.name, app.css]),
        [
            ['Shop', 'css/shop/index.css'],
            ['Panel', 'css/panel/index.css'],
        ],
    );

    async function preview(stylesheet?: string): Promise<Record<string, unknown>> {
        return command(
            { action: 'preview', id, path: 'components/Badge.vue', app: { stylesheet } },
            config,
        );
    }

    assert.match(String((await preview('css/shop/index.css')).css), /padding:\s*1px/);
    assert.match(String((await preview('css/panel/index.css')).css), /padding:\s*2px/);
    assert.equal((await preview()).css, '');

    for (const stylesheet of [
        '../storage/x.css',
        'css/none.css',
        'ts/shop/index.ts',
        '/etc/x.css',
    ]) {
        assert.ok((await preview(stylesheet)).error, stylesheet);
    }
});

test('one review holds files of two apps, each with its own styles', async (t) => {
    const { root, storage } = await twoApps(t);
    const project = await viteProject(root);

    async function draft(
        path: string,
        app: string,
    ): Promise<Parameters<typeof reviewChanges>[1][0]> {
        const { version, entry } = await buildPreview(project, path);
        const [site] = targets(entry!);

        return {
            path,
            version: version!,
            edits: { [site.id]: { $text: 'Changed ' + app } },
            app: { stylesheet: `css/${app}/index.css` },
        };
    }

    const drafts = [
        await draft('ts/shop/Components/Cart.vue', 'shop'),
        await draft('ts/panel/Components/Orders.vue', 'panel'),
    ];
    const theme = {
        path: 'css/panel/index.css',
        version: (await buildPreview({ ...project, css: 'css/panel/index.css' }, drafts[1].path))
            .theme!.version,
        edits: { '--accent': '#778899' },
    };
    const review = await reviewChanges(project, drafts, theme);
    assert.match(review.files[0].preview.css, /padding:\s*1px/);
    assert.match(review.files[0].preview.css, /#112233/);
    assert.match(review.files[1].preview.css, /padding:\s*2px/);
    assert.match(review.files[1].preview.css, /#778899/);
    await assert.rejects(
        reviewChanges(project, drafts.slice(0, 1), theme),
        /stylesheet/,
        'a review cannot change the styles of an app that it does not show',
    );

    await applyChanges(project, drafts, review.fingerprint, () => true, storage, undefined, theme);
    assert.match(await readFile(join(root, 'ts/shop/Components/Cart.vue'), 'utf8'), /Changed shop/);
    assert.match(await readFile(join(root, 'css/panel/index.css'), 'utf8'), /#778899/);
    assert.equal(
        await readFile(join(root, 'css/shop/index.css'), 'utf8'),
        files['css/shop/index.css'],
    );
});

test('an agent sees the apps and adds a component to one of them', async (t) => {
    const { root } = await twoApps(t);
    const page = empty();

    function run(tool: string, input: object): ReturnType<typeof projectTool> {
        return projectTool({ root }, tool, { token: '', path: '', ...input }, page);
    }

    assert.deepEqual(((await run('list_project_entries', {})) as { apps: object[] }).apps, [
        { name: 'Shop', folder: 'ts/shop' },
        { name: 'Panel', folder: 'ts/panel' },
    ]);
    await run('insert_component', { path: 'project/ts/panel/Components/Orders.vue' });
    await run('insert_component', { path: 'project/components/Badge.vue', app: 'Panel' });
    await run('insert_component', { path: 'project/components/Badge.vue' });
    await assert.rejects(
        run('insert_component', { path: 'project/components/Badge.vue', app: 'Blog' }),
        /Shop, Panel/,
    );
    assert.deepEqual(
        page.nodes.map(({ source }) => source!.stylesheet),
        ['css/panel/index.css', 'css/panel/index.css', 'css/shop/index.css'],
    );

    const color = { token: '--accent', value: '#abcdef' };
    await assert.rejects(run('set_project_token', color), /Shop, Panel/);
    await run('set_project_token', { ...color, app: 'Panel' });
    assert.deepEqual(page.viteTokens, {
        [themeKey(page.nodes[0].source!)]: { '--accent': '#abcdef' },
    });
});
