import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import {
    applyPreview,
    applyTheme,
    buildPreview,
    renderShared,
    reviewPreview,
    SourceConflict,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

const page = 'src/components/Overview.jsx';
const notice = 'src/Notice.tsx';
const button = 'src/components/Button.tsx';

async function fixture(
    context: TestContext,
    source?: string,
): Promise<{ project: Project; storage: string; read: (path: string) => Promise<string> }> {
    const directory = await mkdtemp(join(tmpdir(), 'penbend-jsx-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    const root = join(directory, 'studio');
    await cp('examples/react/studio', root, {
        recursive: true,
        filter: (path) => ! /\/(node_modules|dist)$/.test(path),
    });
    await symlink(resolve('node_modules'), join(root, 'node_modules'));

    if (source) {
        await writeFile(join(root, page), source);
    }

    return {
        project: await viteProject(root),
        storage: directory,
        read: (path: string) => readFile(join(root, path), 'utf8'),
    };
}

test('React reviews child props and CSS, applies only the reviewed version, and compares shared defaults', async (context) => {
    const { project, read } = await fixture(context);
    const preview = await buildPreview(project, page);
    const component = await buildPreview(project, notice);
    const version = preview.version!;
    const child = preview.entry!.sites[0];
    assert.equal(child.componentPath, notice);
    assert.deepEqual(child.props, { title: 'string', enabled: 'boolean', date: 'string' });
    const main = preview.entry!.elements[0];
    const edits: import('../src/frameworks/shared/nested.ts').NestedValues = {
        [child.id]: { title: 'Meet & greet', enabled: false },
        [main.id]: { 'padding-top': '20px' },
    };
    const plan = await reviewPreview(project, page, version, edits);
    const code = plan.entry!.source;
    assert.match(code, /title="Meet &amp; greet" enabled=\{false\}/);
    assert.match(code, /style=\{\{ paddingTop: "20px" \}\}/);
    const shared = {
        path: notice,
        edits: {},
        version: component.version!,
        structure: {
            version: component.version!,
            steps: [{ kind: 'defaults' as const, id: '', changes: { enabled: false } }],
        },
    };
    const together = await renderShared(project, page, undefined, [shared]);
    assert.notEqual(together.js, preview.js);
    assert.equal(await read(notice), component.entry!.source);
    await assert.rejects(
        applyPreview(project, page, version, edits, () => false),
        SourceConflict,
    );
    await assert.rejects(
        applyPreview(project, page, version, edits, () => true, undefined, 'stale'),
        SourceConflict,
    );
    assert.equal(await read(page), preview.entry!.source);
    await applyPreview(project, page, version, edits, () => true, undefined, plan.fingerprint);
    assert.equal(await read(page), code);
    await assert.rejects(
        applyPreview(project, page, version, edits, () => true),
        SourceConflict,
    );
    const theme = preview.theme!;
    assert.equal(theme.tokens['--accent'].value, '#352960');
    await applyTheme(
        project,
        theme.path,
        theme.version,
        { '--accent': '#bbbbbb' },
        [{ path: page, version: plan.version! }],
        () => true,
    );
    assert.match(await read(theme.path), /--accent: #bbbbbb/);
});

test('React opens a component that comes from an index file', async (context) => {
    const { project } = await fixture(
        context,
        `import { Notice, Action as Save } from './parts';
        export default function Overview() {
            return <Notice title="Read this"><Save label="Save" /></Notice>;
        }`,
    );
    const parts = join(project.root, 'src/components/parts');
    await mkdir(parts);
    await writeFile(
        join(parts, 'index.ts'),
        'export * from \'../../Notice\'; export { Button as Action } from \'./buttons\';',
    );
    await writeFile(join(parts, 'buttons.ts'), 'export { default as Button } from \'../Button\';');
    const { entry } = await buildPreview(project, page);
    assert.deepEqual(
        entry!.sites.map(({ name, componentPath }) => [name, componentPath]),
        [
            ['Notice', notice],
            ['Save', button],
        ],
    );
    assert.equal(entry!.sites[0].props?.title, 'string');
});

test('React inserts, wraps, reorders, swaps and removes component imports without losing directives', async (context) => {
    const { project } = await fixture(
        context,
        '\'use client\';\nexport default () => <main><p>Hello</p></main>',
    );
    const preview = await buildPreview(project, page);
    const version = preview.version!;
    const [main, paragraph] = preview.entry!.elements;
    const steps = [
        { kind: 'component' as const, id: main.id, path: button, placement: 'inside' as const },
    ];
    const insertion = await buildPreview(project, page, { draft: { version, steps } });
    assert.deepEqual(insertion.entry!.sites[0].emptySlots, ['default']);
    const nested = await buildPreview(project, page, {
        draft: {
            version,
            steps: [
                ...steps,
                {
                    kind: 'component',
                    id: 'n0',
                    path: notice,
                    placement: 'inside',
                    slotKey: '$empty-default',
                },
                { kind: 'up', id: 'n0' },
                { kind: 'wrap', id: paragraph.id, layout: 'flex' },
            ],
        },
    });
    assert.match(nested.entry!.source, /^'use client';\nimport Button/);
    assert.match(
        nested.entry!.source,
        /<Button><Notice \/><\/Button><div style=\{\{ display: "flex" \}\}><p>Hello/,
    );
    const swapped = await buildPreview(project, page, {
        draft: { version, steps: [...steps, { kind: 'swap', id: 'n0', path: notice }] },
    });
    assert.doesNotMatch(swapped.entry!.source, /Button/);
    assert.match(swapped.entry!.source, /import \{ Notice \}/);
    const reset = await buildPreview(project, page, {
        draft: { version, steps: [...steps, { kind: 'remove', id: 'n0' }] },
    });
    assert.equal(reset.entry!.source, preview.entry!.source);
});

test('React extraction reviews both files, rolls back a failed write and publishes the verified pair', async (context) => {
    const { project, storage, read } = await fixture(
        context,
        'export default () => <main><section><h2>Today</h2><p>Meet up</p></section></main>',
    );
    const initial = await buildPreview(project, page);
    const [, section, heading] = initial.entry!.elements;
    const path = 'src/components/Agenda.jsx';
    const version = initial.version!;
    const steps = [
        {
            kind: 'extract' as const,
            id: section.id,
            edits: { [heading.id]: { $text: 'Saturday' } },
            path,
        },
    ];
    const proposals = [{ path: page, version, edits: {}, structure: { version, steps } }];
    const plan = await reviewChanges(project, proposals);
    assert.deepEqual(plan.files[0].related, [path]);
    assert.match(plan.files[1].preview.entry!.source, /title = "Saturday"/);
    await assert.rejects(read(path), /ENOENT/);
    assert.equal(await read(page), initial.entry!.source);
    await assert.rejects(
        applyChanges(
            project,
            proposals,
            plan.fingerprint,
            () => true,
            storage,
            async () => {
                throw new Error('Interrupted');
            },
        ),
        /Interrupted/,
    );
    await assert.rejects(read(path), /ENOENT/);
    assert.equal(await read(page), initial.entry!.source);
    await applyChanges(project, proposals, plan.fingerprint, () => true, storage);

    for (const file of plan.files) {
        assert.equal(await read(file.path), file.preview.entry!.source);
    }

    const saved = await buildPreview(project, page);
    assert.equal(saved.entry!.sites[0].componentPath, path);
    assert.equal(saved.entry!.sites[0].props?.title, 'string');
});

test('React reviews real Tailwind className edits and maps their CSS token usage', async (context) => {
    const { project } = await fixture(
        context,
        'export default () => <main className="p-4 md:p-8 bg-paper"><h1>Studio</h1></main>',
    );
    await writeFile(
        project.config,
        `
        import react from '@vitejs/plugin-react';
        import tailwind from '@tailwindcss/vite';
        export default { plugins: [react(), tailwind()] };
    `,
    );
    await writeFile(
        join(project.root, project.css!),
        '@import "tailwindcss";\n@theme static { --color-paper: #fafafa; --color-ink: #223344; }',
    );
    const before = await buildPreview(project, page);
    const [main] = before.entry!.elements;
    assert.ok(
        before.theme?.usage?.['--color-paper']?.some((line) => line.includes('Overview.jsx:1')),
    );
    const after = await reviewPreview(project, page, before.version!, {
        [main.id]: { 'tw-p': 'p-6', 'tw-bg': 'bg-ink' },
    });
    assert.match(after.entry!.source, /className="p-6 md:p-8 bg-ink"/);
    assert.match(after.css, /\.bg-ink/);
    await assert.rejects(
        reviewPreview(project, page, before.version!, {
            [main.id]: { 'tw-bg': 'bg-missing' },
        }),
        /utility|class|Unsupported/i,
    );
});

test('untyped JSX child props derive types from this usage without unlocking other bindings', async (context) => {
    const { project } = await fixture(
        context,
        `
        import Badge from '../components/Badge';
        export default () => <main><Badge label="Closed" active /><Badge label={getTitle()} /></main>;
    `,
    );
    await writeFile(
        join(project.root, 'src/components/Badge.jsx'),
        'export default function Badge({label, active}) { return <span aria-current={active}>{label}</span> }',
    );
    const before = await buildPreview(project, page);
    const [first, second] = before.entry!.sites;
    assert.deepEqual(first.props, { label: 'string', active: 'boolean' });
    assert.deepEqual(second.props, {});
    const after = await reviewPreview(project, page, before.version!, {
        [first.id]: { label: 'Open', active: false },
    });
    assert.match(
        after.entry!.source,
        /<Badge label="Open" active=\{false\} \/><Badge label=\{getTitle\(\)\}/,
    );
    await assert.rejects(
        reviewPreview(project, page, before.version!, {
            [second.id]: { label: 'No' },
        }),
        /Unsupported/,
    );
});
