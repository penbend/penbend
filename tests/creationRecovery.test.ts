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
    component: 'src/components/EventNote.vue',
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

async function states({ project, parent }: InterruptedCreation): Promise<string[] | undefined> {
    return (await pendingCreation(project, parent))?.files.map(({ state }) => state);
}

test('a creation that stopped can finish with the reviewed bytes only', async (context) => {
    const stopped = await interrupted(context);
    const { parent, project, root, review } = stopped;
    const [file] = review.files;
    const target = join(root, file.path);
    assert.equal((await pendingCreation(project, parent))?.fingerprint, review.fingerprint);
    assert.deepEqual(await states(stopped), ['created']);
    // The process can also stop before the file has its name.
    await rm(target);
    assert.deepEqual(await states(stopped), ['ready']);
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
    assert.equal(await readFile(target, 'utf8'), file.code);
    assert.ok(
        ! (await readdir(join(root, 'src'), { recursive: true })).some((path) =>
            /\.penbend-/.test(path),
        ),
    );
});
test('recovery detects an edit from outside, and release keeps it', async (context) => {
    const stopped = await interrupted(context);
    const { parent, project, root, review } = stopped;
    const target = join(root, draft.component);
    await writeFile(target, 'Team edit');
    assert.deepEqual(await states(stopped), ['conflict']);
    await assert.rejects(
        recoverCreation(project, parent, review.fingerprint, 'finish', () => true),
        SourceConflict,
    );
    await recoverCreation(project, parent, review.fingerprint, 'release', () => true);
    assert.equal(await readFile(target, 'utf8'), 'Team edit');
    assert.equal(await pendingCreation(project, parent), undefined);
});
test('a removed destination folder does not lock the project out of recovery', async (context) => {
    const stopped = await interrupted(context);
    const { parent, root, project, review } = stopped;
    await rm(join(root, 'src/components'), { recursive: true });
    assert.deepEqual(await states(stopped), ['missing']);
    await assert.rejects(
        recoverCreation(project, parent, review.fingerprint, 'finish', () => true),
        SourceConflict,
    );
    await recoverCreation(project, parent, review.fingerprint, 'release', () => true);
    assert.equal(await pendingCreation(project, parent), undefined);
});
