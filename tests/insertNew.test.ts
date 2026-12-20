import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import {
    buildPreview,
    type CompiledPreview,
    SourceConflict,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { pendingChanges, resolveChanges } from '../src/server/changeRecovery.ts';
import { createFiles, type ReviewedFiles, reviewFiles } from '../src/server/newFiles.ts';

import type { Creation } from '../src/core/creation.ts';
import type { Project } from '../src/frameworks/shared/project.ts';

interface Fixture {
    storage: string;
    project: Project;
    design: Creation;
    before: string;
    created: string;
    target: string;
    insert: { path: string; version: string; id: string; placement: 'inside' };
    page: CompiledPreview;
    publish: (
        fingerprint: string,
        hook?: (path: string) => Promise<void>,
    ) => Promise<ReviewedFiles>;
}

async function fixture(context: TestContext): Promise<Fixture> {
    const storage = await mkdtemp(join(tmpdir(), 'vue-insert-new-'));
    context.after(() => rm(storage, { recursive: true, force: true }));
    const root = join(storage, 'atlas');
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/pages/Board.vue';
    const page = await buildPreview(project, path);
    const insert = {
        path,
        version: page.version!,
        id: page.entry!.elements.find((site) => site.name === 'section')!.id,
        placement: 'inside' as const,
    };
    const component = 'src/components/GuestNote.vue';
    const design: Creation = {
        insert,
        component,
        title: 'Open call',
        heading: '',
        description: 'Register by noon',
        accent: '#994422',
    };
    const target = join(root, path);
    const created = join(root, component);
    const before = await readFile(target, 'utf8');

    function publish(
        fingerprint: string,
        hook?: (path: string) => Promise<void>,
    ): Promise<ReviewedFiles> {
        return createFiles(project, design, fingerprint, () => true, hook, storage);
    }

    return { storage, project, design, before, created, target, insert, page, publish };
}

test('a new component can be previewed, patched and inserted into an existing page', async (context) => {
    const { storage, project, design, before, created, target, insert, publish } =
        await fixture(context);
    const plan = await reviewFiles(project, design);
    assert.ok(plan.baseline);
    assert.doesNotMatch(plan.baseline.js, /Open call/);
    assert.match(plan.baseline.js, /Type in motion/);
    assert.equal(plan.files.length, 2);
    const page = plan.files[1];
    assert.equal(page.path, insert.path);
    assert.match(page.code, /import GuestNote from "..\/components\/GuestNote.vue"/);
    assert.match(page.code, /<GuestNote \/>\s*<\/section>/);
    assert.match(page.preview.js, /Open call/);
    assert.match(page.patch!, /\+ +<GuestNote/);
    assert.equal(
        page.patch!.split('\n').filter((line) => line.startsWith('-') && ! line.startsWith('---'))
            .length,
        0,
    );
    assert.equal(page.patch!.split('\n').filter((line) => line.startsWith('@@')).length, 2);
    execFileSync('git', ['apply', '--check', '-'], { cwd: project.root, input: plan.patch });
    execFileSync('git', ['apply', '-'], { cwd: project.root, input: plan.patch });
    assert.equal(await readFile(target, 'utf8'), page.code);
    assert.equal(await readFile(created, 'utf8'), plan.files[0].code);
    execFileSync('git', ['apply', '-R', '-'], { cwd: project.root, input: plan.patch });
    assert.equal(await readFile(target, 'utf8'), before);
    await assert.rejects(readFile(created));
    await assert.rejects(
        createFiles(project, design, plan.fingerprint, () => false, undefined, storage),
        SourceConflict,
    );
    await assert.rejects(publish('0'.repeat(64)), SourceConflict);
    await publish(plan.fingerprint);
    assert.equal(await readFile(target, 'utf8'), page.code);
    assert.equal(await readFile(created, 'utf8'), plan.files[0].code);
    assert.equal(await pendingChanges(project, storage), undefined);
    const actual = await buildPreview(project, insert.path);
    assert.equal(actual.entry?.sites.at(-1)?.componentPath, design.component);
});
test('before and after positions target one layer and stale edits block the whole operation', async (context) => {
    const { project, page, design, insert, before, created, target } = await fixture(context);
    const id = page.entry!.sites.find((site) => site.name === 'SessionCard')!.id;

    for (const placement of ['before', 'after'] as const) {
        const result = await reviewFiles(project, {
            ...design,
            insert: { ...insert, id, placement },
        });
        const code = result.files[1].code;
        assert.equal(
            code.indexOf('<GuestNote') < code.indexOf('<SessionCard'),
            placement === 'before',
        );
    }

    for (const change of [
        { page: 'src/pages/New.vue' },
        { component: undefined },
        { insert: { ...insert, path: 'src/components/SessionCard.vue' } },
        { insert: { ...insert, id: 'missing' } },
    ]) {
        await assert.rejects(reviewFiles(project, { ...design, ...change }));
    }

    const review = await reviewFiles(project, design);
    await writeFile(target, before + '\n<!-- Team change -->');
    await assert.rejects(
        createFiles(project, design, review.fingerprint, () => true, undefined, project.root),
        SourceConflict,
    );
    await assert.rejects(readFile(created));
});
test('a concurrent page edit after creation rolls back only the new component', async (context) => {
    const { project, design, created, target, publish, before } = await fixture(context);
    const plan = await reviewFiles(project, design);
    await assert.rejects(
        publish(plan.fingerprint, async () => writeFile(target, before + '\n<!-- Edited -->')),
        SourceConflict,
    );
    await assert.rejects(readFile(created));
    assert.equal(await readFile(target, 'utf8'), before + '\n<!-- Edited -->');
});

for (const position of [1, 2]) {
    test('mixed recovery rolls back a crash after file ' + position, async (context) => {
        const { project, storage, design, created, target, before } = await fixture(context);
        const plan = await reviewFiles(project, design);
        const job = `import {createFiles} from './src/server/newFiles.ts'
 let i=0
 await createFiles(${JSON.stringify(project)},${JSON.stringify(design)},'${plan.fingerprint}',()=>true,async()=>{if(++i===${position})process.exit(79)},${JSON.stringify(storage)})`;
        assert.throws(
            () =>
                execFileSync(process.execPath, ['--input-type=module', '-e', job], {
                    stdio: 'pipe',
                }),
            (error: unknown) => error instanceof Error && 'status' in error && error.status === 79,
        );
        const record = await pendingChanges(project, storage);
        assert.deepEqual(
            record?.files.map((file) => file.state),
            ['updated', position === 1 ? 'original' : 'updated'],
        );

        if (position === 2) {
            const copy = created + '.hold';
            await rename(created, copy);
            await writeFile(created, plan.files[0].code);
            await assert.rejects(
                resolveChanges(project, storage, record!.id, 'restore', () => true),
                SourceConflict,
            );
            assert.equal(await readFile(created, 'utf8'), plan.files[0].code);
            await rename(copy, created);
        }

        await resolveChanges(project, storage, record!.id, 'restore', () => true);
        assert.equal(await readFile(target, 'utf8'), before);
        await assert.rejects(readFile(created));
        assert.equal(await pendingChanges(project, storage), undefined);
        assert.ok(
            ! (await readdir(project.root, { recursive: true })).some((name) =>
                /\.penbend-/.test(name),
            ),
        );
    });
}

test('a late edit to the published page keeps the component it imports', async (context) => {
    const { project, design, created, target, publish, insert, storage } = await fixture(context);
    const plan = await reviewFiles(project, design);
    const external = plan.files[1].code + '\n<!-- Team change -->';
    await assert.rejects(
        publish(plan.fingerprint, async (path) => {
            if (path === insert.path) {
                await writeFile(target, external);
                throw new Error('interrupted');
            }
        }),
        SourceConflict,
    );
    const record = await pendingChanges(project, storage);
    assert.deepEqual(
        record?.files.map((file) => file.state),
        ['updated', 'conflict'],
    );
    await assert.rejects(
        resolveChanges(project, storage, record!.id, 'restore', () => true),
        SourceConflict,
    );
    await resolveChanges(project, storage, record!.id, 'release', () => true);
    assert.equal(await readFile(target, 'utf8'), external);
    assert.equal(await readFile(created, 'utf8'), plan.files[0].code);
});
test('editing the new component stops the page write and release removes only the temporary link', async (context) => {
    const { project, design, created, target, before, publish, storage } = await fixture(context);
    const plan = await reviewFiles(project, design);
    const external = plan.files[0].code + '\n<!-- Team change -->';
    const updates: string[] = [];
    await assert.rejects(
        publish(plan.fingerprint, async (path) => {
            updates.push(path);

            if (path === design.component) {
                await writeFile(created, external);
            }
        }),
        SourceConflict,
    );
    const record = await pendingChanges(project, storage);
    assert.deepEqual(
        record?.files.map((file) => file.state),
        ['conflict', 'original'],
    );
    await resolveChanges(project, storage, record!.id, 'release', () => true);
    assert.equal(await readFile(target, 'utf8'), before);
    assert.equal(await readFile(created, 'utf8'), external);
    assert.deepEqual(updates, [design.component]);
    assert.ok(
        ! (await readdir(project.root, { recursive: true })).some((name) => /\.penbend-/.test(name)),
    );
});
test('a change to a local script or stylesheet invalidates an insertion even with identical output', async (context) => {
    const { project, design, created, target, before, publish, insert } = await fixture(context);
    const source = before.replace(
        '<script setup lang="ts">',
        '<script setup lang="ts">\nimport "../local.ts"',
    );
    const modules = {
        'src/local.ts': 'import "./helper.js"\nimport "./local.css"',
        'src/helper.js': 'export const label = "label"',
        'src/local.css': 'h2 { color: #333 }',
    };
    await writeFile(target, source);

    for (const [path, contents] of Object.entries(modules)) {
        await writeFile(join(project.root, path), contents);
    }

    const current = await buildPreview(project, insert.path);
    insert.version = current.version!;
    insert.id = current.entry!.elements.find((site) => site.name === 'section')!.id;
    const plan = await reviewFiles(project, design);

    for (const [path, contents] of Object.entries(modules)) {
        assert.ok(
            plan.files[1].preview.inputs.some(([currentPath]) => currentPath === path),
            path,
        );
        const file = join(project.root, path);
        await assert.rejects(
            publish(plan.fingerprint, async () => writeFile(file, contents + '\n/* changed */')),
            SourceConflict,
        );
        await assert.rejects(readFile(created));
        assert.equal(await readFile(target, 'utf8'), source);
        await writeFile(file, contents);
    }
});
