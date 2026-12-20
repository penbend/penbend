import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { SourceConflict, viteProject } from '../src/frameworks/shared/vite.ts';
import {
    createFiles,
    pendingCreation,
    recoverCreation,
    type ReviewedFiles,
    reviewFiles,
} from '../src/server/newFiles.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

interface InterruptedCreation {
    parent: string;
    root: string;
    project: Project;
    review: ReviewedFiles;
}

const draft = {
    page: 'src/pages/Closing.vue',
    component: 'src/components/EventNote.vue',
    heading: 'Guide',
    title: 'Late arrivals',
    description: 'The doors open at 18:30.',
    accent: '#19534c',
};

async function interrupted(context: TestContext): Promise<InterruptedCreation> {
    const parent = await mkdtemp(join(tmpdir(), 'vue-crash-'));
    context.after(() => rm(parent, { recursive: true, force: true }));
    const root = join(parent, 'atlas');
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const review = await reviewFiles(project, draft);
    const script = `
 import {createFiles} from './src/server/newFiles.ts'
 await createFiles(${JSON.stringify(project)},${JSON.stringify(draft)},'${review.fingerprint}',()=>true,async()=>process.exit(79),${JSON.stringify(parent)})
 `;
    assert.throws(
        () =>
            execFileSync(process.execPath, ['--input-type=module', '-e', script], {
                stdio: 'pipe',
            }),
        (error: unknown) => error instanceof Error && 'status' in error && error.status === 79,
    );

    return { parent, root, project, review };
}

test('a process exit after the first file can be recovered with the reviewed bytes only', async (context) => {
    const { parent, project, root, review } = await interrupted(context);
    const pending = await pendingCreation(project, parent);
    assert.equal(pending?.fingerprint, review.fingerprint);
    assert.deepEqual(
        pending?.files.map((file) => file.state),
        ['created', 'ready'],
    );
    await assert.rejects(
        createFiles(project, draft, review.fingerprint, () => true, undefined, parent),
        SourceConflict,
    );
    await assert.rejects(
        recoverCreation(project, parent, 'bad', 'finish', () => true),
        SourceConflict,
    );
    await assert.rejects(
        recoverCreation(project, parent, review.fingerprint, 'finish', () => false),
        SourceConflict,
    );
    await recoverCreation(project, parent, review.fingerprint, 'finish', () => true);
    assert.equal(await pendingCreation(project, parent), undefined);

    for (const file of review.files) {
        assert.equal(await readFile(join(root, file.path), 'utf8'), file.code);
    }

    assert.ok(
        ! (await readdir(join(root, 'src'), { recursive: true })).some((path) =>
            /\.penbend-/.test(path),
        ),
    );
});
test('recovery detects external edits and release preserves published and unrelated files', async (context) => {
    const { parent, project, root, review } = await interrupted(context);
    await writeFile(join(root, draft.component), 'Team edit');
    await writeFile(join(root, draft.page), 'Another page');
    const item = await pendingCreation(project, parent);
    assert.deepEqual(
        item?.files.map((file) => file.state),
        ['conflict', 'conflict'],
    );
    await assert.rejects(
        recoverCreation(project, parent, review.fingerprint, 'finish', () => true),
        SourceConflict,
    );
    await recoverCreation(project, parent, review.fingerprint, 'release', () => true);
    assert.equal(await readFile(join(root, draft.component), 'utf8'), 'Team edit');
    assert.equal(await readFile(join(root, draft.page), 'utf8'), 'Another page');
    assert.equal(await pendingCreation(project, parent), undefined);
});
test('a removed destination folder does not lock the project out of recovery', async (context) => {
    const { parent, root, project, review } = await interrupted(context);
    await rm(join(root, 'src/pages'), { recursive: true });
    assert.deepEqual(
        (await pendingCreation(project, parent))?.files.map((file) => file.state),
        ['created', 'missing'],
    );
    await assert.rejects(
        recoverCreation(project, parent, review.fingerprint, 'finish', () => true),
        SourceConflict,
    );
    await recoverCreation(project, parent, review.fingerprint, 'release', () => true);
    assert.equal(await readFile(join(root, draft.component), 'utf8'), review.files[0].code);
    assert.equal(await pendingCreation(project, parent), undefined);
});
