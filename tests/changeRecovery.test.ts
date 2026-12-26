import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { buildPreview, SourceConflict, viteProject } from '../src/frameworks/shared/vite.ts';
import { applyChanges, pendingChanges, resolveChanges } from '../src/server/changeRecovery.ts';
import { type Proposal, reviewChanges, type ReviewedChanges } from '../src/server/changeSet.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

interface Fixture {
    project: Project;
    storage: string;
    first: string;
    second: string;
    crash: () => void;
    proposals: Proposal[];
    review: ReviewedChanges;
    before: string[];
}

async function fixture(context: TestContext): Promise<Fixture> {
    const storage = await mkdtemp(join(tmpdir(), 'vue-apply-set-'));
    const root = join(storage, 'atlas');
    context.after(() => rm(storage, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/Board.vue';
    const shared = 'src/components/SessionCard.vue';
    const page = await buildPreview(project, path);
    const card = await buildPreview(project, shared);
    const proposals = [
        {
            path,
            version: page.version!,
            edits: {
                [page.entry!.sites.find((site) => site.name === 'SessionCard')!.id]: {
                    title: 'Field notes',
                },
            },
        },
        {
            path: shared,
            version: card.version!,
            edits: { [card.entry!.elements[0].id]: { 'border-radius': '43px' } },
        },
    ];
    const review = await reviewChanges(project, proposals);
    const first = join(root, path);
    const second = join(root, shared);

    function crash(): void {
        const script = `import {applyChanges} from './src/server/changeRecovery.ts'
 await applyChanges(${JSON.stringify(project)},${JSON.stringify(proposals)},'${review.fingerprint}',()=>true,${JSON.stringify(storage)},async()=>process.exit(79))`;
        assert.throws(
            () =>
                execFileSync(process.execPath, ['--input-type=module', '-e', script], {
                    stdio: 'pipe',
                }),
            (error: unknown) => error instanceof Error && 'status' in error && error.status === 79,
        );
    }

    return {
        project,
        storage,
        first,
        second,
        crash,
        proposals,
        review,
        before: [page.entry!.source, card.entry!.source],
    };
}

test('batch apply rejects stale review or revoked access then applies exactly the verified patch', async (context) => {
    const { project, storage, first, second, proposals, review, before } = await fixture(context);
    await assert.rejects(
        applyChanges(project, proposals, review.fingerprint, () => false, storage),
        SourceConflict,
    );
    await assert.rejects(
        applyChanges(project, proposals, 'd'.repeat(64), () => true, storage),
        SourceConflict,
    );
    assert.equal(await readFile(first, 'utf8'), before[0]);
    await applyChanges(project, proposals, review.fingerprint, () => true, storage);

    for (const [index, target] of [first, second].entries()) {
        assert.equal(await readFile(target, 'utf8'), review.files[index].preview.entry!.source);
    }

    assert.equal(await pendingChanges(project, storage), undefined);
});
test('a late conflict keeps external work and rolls back only published unchanged files', async (context) => {
    const { project, storage, first, second, proposals, review, before } = await fixture(context);
    await assert.rejects(
        applyChanges(
            project,
            proposals,
            review.fingerprint,
            () => true,
            storage,
            async () => writeFile(second, 'Team changes'),
        ),
        SourceConflict,
    );
    assert.equal(await readFile(first, 'utf8'), before[0]);
    assert.equal(await readFile(second, 'utf8'), 'Team changes');
    assert.equal(await pendingChanges(project, storage), undefined);
});
test('an interrupted set can recover both original versions with no temp files left', async (context) => {
    const { project, storage, first, second, crash, proposals, review, before } =
        await fixture(context);
    crash();
    const record = await pendingChanges(project, storage);
    assert.deepEqual(
        record?.files.map((file) => file.state),
        ['updated', 'original'],
    );
    await assert.rejects(
        applyChanges(project, proposals, review.fingerprint, () => true, storage),
        SourceConflict,
    );
    await assert.rejects(
        resolveChanges(project, storage, record!.id, 'restore', () => false),
        SourceConflict,
    );
    await resolveChanges(project, storage, record!.id, 'restore', () => true);
    assert.equal(await readFile(first, 'utf8'), before[0]);
    assert.equal(await readFile(second, 'utf8'), before[1]);
    assert.equal(await pendingChanges(project, storage), undefined);
    assert.ok(
        ! (await readdir(join(project.root, 'src'), { recursive: true })).some((path) =>
            /\.penbend-/.test(path),
        ),
    );
});
test('recovery cannot overwrite an intervening edit or release a different receipt', async (context) => {
    const { project, storage, first, second, crash, before } = await fixture(context);
    crash();
    await writeFile(first, 'New edit');
    const pending = await pendingChanges(project, storage);
    assert.equal(pending?.files[0].state, 'conflict');
    assert.equal(pending?.files[0].before, before[0]);
    await assert.rejects(
        resolveChanges(project, storage, pending!.id, 'restore', () => true),
        SourceConflict,
    );
    await assert.rejects(
        resolveChanges(project, storage, 'other', 'release', () => true),
        SourceConflict,
    );
    await resolveChanges(project, storage, pending!.id, 'release', () => true);
    assert.equal(await readFile(first, 'utf8'), 'New edit');
    assert.equal(await readFile(second, 'utf8'), before[1]);
});
test('changing the stylesheet after the first rename rolls both Vue files back', async (context) => {
    const { project, storage, first, second, proposals, review, before } = await fixture(context);
    const sheet = join(project.root, project.css!);
    const edit = (await readFile(sheet, 'utf8')) + '\n/* Another editor */';
    await assert.rejects(
        applyChanges(
            project,
            proposals,
            review.fingerprint,
            () => true,
            storage,
            async () => writeFile(sheet, edit),
        ),
        SourceConflict,
    );
    assert.equal(await readFile(sheet, 'utf8'), edit);
    assert.equal(await readFile(first, 'utf8'), before[0]);
    assert.equal(await readFile(second, 'utf8'), before[1]);
});
