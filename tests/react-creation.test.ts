import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { parse } from '@babel/parser';

import { unusedName } from '../src/core/creationDrafts.ts';
import { add, empty } from '../src/core/model.ts';
import { exportReact } from '../src/frameworks/react/export.ts';
import { reactComponent } from '../src/frameworks/react/inspect.ts';
import { componentInputs, frameFiles } from '../src/frameworks/shared/creation.ts';
import { exportPath } from '../src/frameworks/shared/export.ts';
import { buildPreview, SourceConflict, viteProject } from '../src/frameworks/shared/vite.ts';
import { read } from '../src/mcp/canvas.ts';
import { createFiles, reviewFiles } from '../src/server/newFiles.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

const note = {
    title: 'After hours',
    description: 'Our new collection.',
    accent: '#19534c',
};
const component = 'src/components/Artwork.tsx';
const include = 'src/components/Caption.tsx';
const caption = `export function Caption({label, children, highlighted = false}: {
    label: string; children?: React.ReactNode; highlighted?: boolean
}) {
    return <article><b>{label}</b>{children}</article>
}`;

async function fixture(context: TestContext): Promise<Project> {
    const root = await mkdtemp(join(tmpdir(), 'react-create-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'src/components'), { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        'import react from "@vitejs/plugin-react"; export default { plugins: [react()] }',
    );
    await writeFile(join(root, include), caption);

    return viteProject(root);
}

test('reviewing a React component builds the exact proposed TSX without writing', async (context) => {
    const project = await fixture(context);
    const props = await componentInputs(project, include);
    assert.deepEqual(props.required, ['label']);
    assert.deepEqual(props.slots, ['default']);
    const frame = empty();
    const item = add(frame, 'vue', 0, 0, add(frame, 'frame', 0, 0).id);
    item.source = {
        path: project.name + '/' + include,
        vite: project.id,
        values: { label: 'East wing', highlighted: true },
        slots: { default: 'Works' },
    };
    const spec = { ...note, component, frame };
    const plan = await reviewFiles(project, spec);
    assert.deepEqual(await readdir(join(project.root, 'src/components')), ['Caption.tsx']);
    const [file] = plan.files;
    assert.match(file.code, /import \{ Caption \} from "\.\/Caption"/);
    assert.deepEqual(file.preview.dependencies, [include]);
    await assert.rejects(
        createFiles(project, spec, plan.fingerprint, () => false),
        SourceConflict,
    );
    await writeFile(join(project.root, include), caption + '\n');
    await assert.rejects(
        createFiles(project, spec, plan.fingerprint, () => true),
        SourceConflict,
    );
    await writeFile(join(project.root, include), caption);
    await createFiles(project, spec, plan.fingerprint, () => true);
    assert.equal(await readFile(join(project.root, component), 'utf8'), file.code);
    assert.equal((await buildPreview(project, component)).version, file.preview.version);
    await assert.rejects(
        reviewFiles(project, { ...note, component: 'src/components/Artwork.jsx' }),
        SourceConflict,
    );
    assert.equal(
        unusedName({ ...note, component }, [component]).component,
        'src/components/Artwork2.tsx',
    );
    const words = await reviewFiles(project, { ...note, component: 'src/components/Words.tsx' });
    assert.equal(reactComponent(words.files[0].code)?.fields[0].initial, note.title);
});

test('drawn React files use scoped responsive CSS, real component children and safe defaults', async (context) => {
    const project = await fixture(context);
    const frame = empty();
    const root = add(frame, 'frame', 50, 100);
    root.tag = 'article';
    root.layout = 'row';
    root.responsive = { mobile: { layout: 'column', w: 300 } };
    const label = add(frame, 'text', 20, 40, root.id);
    label.name = 'Return';
    label.text = '"}</script><script>{bad()}';
    const item = add(frame, 'vue', 0, 0, root.id);
    item.source = {
        path: project.name + '/' + include,
        vite: project.id,
        values: { label: 'East wing' },
        slots: { default: 'Before' },
    };
    const child = add(frame, 'circle', 0, 0, item.id);
    child.slotName = 'default';
    const plan = await reviewFiles(project, { ...note, component, frame });
    const output = plan.files[0];
    assert.match(output.code, /@media \(max-width: 639px\)/);
    assert.match(output.code, /flex-direction: column/);
    assert.match(output.code, /<article className="pb-/);
    assert.match(output.code, /<Caption [^>]+>\s+\{"Before"\}\s+<div/);
    assert.doesNotMatch(output.code, /<script>/);
    assert.equal(reactComponent(output.code)?.fields[0].initial, label.text);
    assert.equal(output.preview.entry?.sites[0].componentPath, include);
    const structure = {
        version: '',
        steps: [
            {
                kind: 'component' as const,
                id: 'target',
                placement: 'inside' as const,
                path: component,
                frame,
            },
        ],
    };
    assert.equal(
        (await frameFiles(project, structure, 'src/components/Hall.tsx')).get(
            join(project.root, component),
        ),
        output.code,
    );
    await assert.rejects(frameFiles(project, structure, 'src/components/One.vue'));
    label.fill = '#123456;}body{display:none}';
    await assert.rejects(reviewFiles(project, { ...note, component, frame }));
    label.fill = '#123456';
    item.source.path = project.name + '/src/components/Caption.vue';
    await assert.rejects(reviewFiles(project, { ...note, component, frame }));
});

test('JSX templates and MCP exports work without TS syntax and preserve draft filenames', async (context) => {
    const project = await fixture(context);
    const plan = await reviewFiles(project, { ...note, component: 'src/components/Note.jsx' });
    parse(plan.files[0].code, { sourceType: 'module', plugins: ['jsx'] });

    const canvas = empty();
    const root = add(canvas, 'frame', 0, 0);
    const label = add(canvas, 'text', 0, 0, root.id);
    label.name = 'Label';
    label.text = 'Hi';
    const document = { active: 'art', canvases: [{ name: 'Art', id: 'art', page: canvas }] };
    const code = read(document, 'export_react', {
        canvas: document.active,
        id: root.id,
        format: 'jsx',
    }).react!;
    parse(code, { sourceType: 'module', plugins: ['jsx'] });
    assert.match(code, /label: text1 = "Hi"/);
    const child = add(canvas, 'vue', 0, 0);
    child.source = {
        path: 'studio/src/Notice.jsx',
        exportName: 'Notice',
        values: {},
        nested: { n1: { title: 'Draft' } },
    };
    assert.equal(exportPath(child), 'studio/src/NoticeDraft3.jsx');
    assert.match(exportReact(canvas), /import \{ Notice \} from "\.\/src\/NoticeDraft3"/);
    child.source.path = 'studio/src/Notice.vue';
    assert.throws(() => exportReact(canvas));
});

test('React creation rejects unsupported paths, props and cross-framework imports', async (context) => {
    const project = await fixture(context);
    const frame = empty();
    const item = add(frame, 'vue', 0, 0, add(frame, 'frame', 0, 0).id);

    for (const [path, values] of [
        [include, {}],
        [include, { label: 'X', onClick: 'x' }],
        ['src/components/Other.vue', {}],
    ] as const) {
        item.source = { path: project.name + '/' + path, vite: project.id, values };
        await assert.rejects(reviewFiles(project, { ...note, component, frame }), path);
    }

    await assert.rejects(reviewFiles(project, { ...note, component: '../components/Other.tsx' }));
    await assert.rejects(reviewFiles(project, { ...note, component: 'src/pages/Other.tsx' }));
    await assert.rejects(reviewFiles(project, { ...note, component, accent: 'red" + run()' }));
});
