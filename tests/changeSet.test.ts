import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { buildPreview, SourceConflict, viteProject } from '../src/frameworks/shared/vite.ts';
import { patchFile, reviewChanges } from '../src/server/changeSet.ts';

test('combine a shared component and its page, reject stale or ambiguous sources and export an applicable patch', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'vue-changes-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/Board.vue';
    const shared = 'src/components/SessionCard.vue';
    const page = await buildPreview(project, path);
    const card = await buildPreview(project, shared);
    const first = {
        path,
        version: page.version!,
        edits: {
            [page.entry!.sites.find((site) => site.name === 'SessionCard')!.id]: {
                title: 'Field notes',
            },
        },
    };
    const second = {
        path: shared,
        version: card.version!,
        edits: { [card.entry!.elements[0].id]: { 'border-radius': '43px' } },
    };
    const proposals = [first, second];
    await assert.rejects(reviewChanges(project, [first, first]), /one draft/i);
    await assert.rejects(
        reviewChanges(project, [{ ...first, version: 'a'.repeat(64) }, second]),
        SourceConflict,
    );
    const result = await reviewChanges(project, proposals);
    const preview = result.files[0].preview;
    assert.match(preview.js, /Field notes/);
    assert.match(preview.js + preview.css, /43px/);
    assert.deepEqual(result.files[0].related, [shared]);
    assert.equal(await readFile(join(root, path), 'utf8'), page.entry!.source);
    assert.equal(await readFile(join(root, shared), 'utf8'), card.entry!.source);
    const solo = await reviewChanges(project, [first]);
    assert.doesNotMatch(solo.files[0].preview.js + solo.files[0].preview.css, /43px/);
    assert.doesNotMatch(solo.patch, /diff --git a\/src\/components\/SessionCard/);
    execFileSync('git', ['apply', '--check', '-'], { cwd: root, input: result.patch });
    execFileSync('git', ['apply', '-'], { cwd: root, input: result.patch });

    for (const file of result.files) {
        assert.equal(await readFile(join(root, file.path), 'utf8'), file.preview.entry?.source);
    }
});
test('unified patch preserves CRLF and missing final newline', () => {
    const file = patchFile('src/Page.vue', 'a\r\nb', 'a\r\nc\r\n');
    assert.match(file, / a\r\n-b\n\\ No newline at end of file\n\+c\r\n$/);
    assert.throws(() => patchFile('../file.vue', 'a', 'b'));
});

test('drawn components stay virtual until a reviewed page and its dependencies are applied together', async (context) => {
    const { empty, add } = await import('../src/core/model.ts');
    const { applyChanges } = await import('../src/server/changeRecovery.ts');
    const { applyPreview } = await import('../src/frameworks/shared/vite.ts');
    const { existsSync } = await import('node:fs');
    const root = await mkdtemp(join(tmpdir(), 'canvas-drop-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/Board.vue';
    const page = await buildPreview(project, path);
    const frame = empty();
    const card = add(frame, 'frame', 0, 0);
    const title = add(frame, 'text', 8, 8, card.id);
    title.name = 'Event title';
    title.text = 'Poster club';
    const id = page.entry!.sites.find((site) => site.name === 'SessionCard')!.id;
    const paths = ['src/components/PrintNight.vue', 'src/components/PrintNight2.vue'];
    const structure = {
        version: page.version!,
        steps: paths.map((path) => ({
            kind: 'component' as const,
            path,
            id,
            placement: 'before' as const,
            frame,
        })),
    };
    const remaining = await reviewChanges(project, [
        {
            path,
            version: page.version!,
            structure: { ...structure, steps: [...structure.steps, { kind: 'remove', id: 'n0' }] },
            edits: {},
        },
    ]);
    assert.deepEqual(
        remaining.files.map((file) => file.path),
        [path, paths[1]],
    );
    assert.doesNotMatch(remaining.patch, /PrintNight\.vue/);
    await assert.rejects(
        buildPreview(project, path, {
            draft: {
                ...structure,
                steps: [{ ...structure.steps[0], path: 'src/components/SessionCard.vue' }],
            },
        }),
        SourceConflict,
    );
    const draft = await buildPreview(project, path, { draft: structure });
    assert.match(draft.js, /Poster club/);
    const edits: import('../src/frameworks/shared/nested.ts').NestedValues = {
        n0: { eventTitle: 'Film night' },
        [id]: { title: 'Studio visit' },
    };
    const proposals = [
        {
            path,
            version: page.version!,
            edits,
            structure: { ...structure, reviewed: draft.version },
        },
    ];
    const plan = await reviewChanges(project, proposals);
    assert.deepEqual(
        plan.files.map((file) => file.path),
        [path, ...paths],
    );
    assert.match(plan.files[0].preview.entry!.source, /Film night/);
    assert.match(plan.patch, /Studio visit/);
    assert.equal(plan.patch.match(/new file mode/g)?.length, 2);

    async function untouched(): Promise<void> {
        for (const currentPath of paths) {
            assert.equal(existsSync(join(root, currentPath)), false);
        }

        assert.equal(await readFile(join(root, path), 'utf8'), page.entry!.source);
    }

    await untouched();
    const storage = root;
    await assert.rejects(applyPreview(project, path, page.version!, edits, () => true, structure));
    await assert.rejects(
        applyChanges(project, proposals, 'a'.repeat(64), () => true, storage),
        SourceConflict,
    );
    await assert.rejects(
        applyChanges(
            project,
            proposals,
            plan.fingerprint,
            () => true,
            storage,
            async (file) => {
                if (file === paths[1]) {
                    throw new Error('interrupted');
                }
            },
        ),
        /interrupted/,
    );
    await untouched();
    await applyChanges(project, proposals, plan.fingerprint, () => true, storage);

    for (const currentFile of plan.files) {
        assert.equal(
            await readFile(join(root, currentFile.path), 'utf8'),
            currentFile.preview.entry!.source,
        );
    }

    await assert.rejects(buildPreview(project, path, { draft: structure }), SourceConflict);
});

test('one review publishes scoped Vue and CSS changes together and rolls both back on failure', async (context) => {
    const { applyChanges } = await import('../src/server/changeRecovery.ts');
    const root = await mkdtemp(join(tmpdir(), 'vue-css-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/Board.vue';
    const before = await buildPreview(project, path);
    const token = '--color-lagoon';
    const theme = {
        path: project.css!,
        version: before.theme!.version,
        edits: { [token]: '#327498' },
    };
    const css = join(root, theme.path);
    const original = await readFile(css, 'utf8');
    const files = [
        {
            path,
            version: before.version!,
            edits: { [before.entry!.elements[0].id]: { 'border-radius': '32px' } },
        },
    ];
    const review = await reviewChanges(project, files, theme);
    assert.match(review.patch, /style\.css/);
    assert.equal(review.files[0].preview.colors[token], '#327498');
    await assert.rejects(reviewChanges(project, files, { ...theme, path: 'other.css' }));
    await assert.rejects(
        reviewChanges(project, files, { ...theme, edits: { [token]: 'var(--x)' } }),
    );
    await assert.rejects(
        applyChanges(
            project,
            files,
            review.fingerprint,
            () => true,
            root,
            async (currentPath) => {
                if (currentPath === theme.path) {
                    throw new Error('interrupted');
                }
            },
            theme,
        ),
        /interrupted/,
    );
    assert.equal(await readFile(css, 'utf8'), original);
    assert.equal(await readFile(join(root, path), 'utf8'), before.entry!.source);
    await applyChanges(project, files, review.fingerprint, () => true, root, undefined, theme);
    assert.match(await readFile(css, 'utf8'), /#327498/);
    assert.match(await readFile(join(root, path), 'utf8'), /32px/);
});
