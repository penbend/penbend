import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { parse } from '@babel/parser';

import { unusedNames } from '../src/core/creationDrafts.ts';
import { add, empty } from '../src/core/model.ts';
import { exportReact } from '../src/frameworks/react/export.ts';
import { reactComponent } from '../src/frameworks/react/inspect.ts';
import { componentInputs, frameFiles } from '../src/frameworks/shared/creation.ts';
import { exportPath } from '../src/frameworks/shared/export.ts';
import { buildPreview, SourceConflict, viteProject } from '../src/frameworks/shared/vite.ts';
import { read } from '../src/mcp/canvas.ts';
import {
    createFiles,
    insertionTargets,
    pendingCreation,
    recoverCreation,
    reviewFiles,
} from '../src/server/newFiles.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

const note = {
    heading: 'Gallery {open}',
    title: 'After hours',
    description: 'Our new collection.',
    accent: '#19534c',
};
const page = 'src/pages/Gallery.tsx';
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
    await mkdir(join(root, 'src/pages'), { recursive: true });
    await mkdir(join(root, 'src/components'));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        'import react from "@vitejs/plugin-react"; export default { plugins: [react()] }',
    );
    await writeFile(join(root, include), caption);

    return viteProject(root);
}

test('reviewing React components and pages builds the exact proposed TSX without writing', async (context) => {
    const project = await fixture(context);
    const props = await componentInputs(project, include);
    assert.deepEqual(props.required, ['label']);
    assert.deepEqual(props.slots, ['default']);
    const spec = {
        ...note,
        component,
        page,
        include,
        values: { label: 'East wing', highlighted: true },
        slots: { default: 'Works' },
    };
    const plan = await reviewFiles(project, spec);
    assert.deepEqual(await readdir(join(project.root, 'src/pages')), []);
    const [card, gallery] = plan.files;
    assert.equal(reactComponent(card.code)?.fields[0].initial, note.title);
    assert.match(gallery.code, /import \{ Caption \} from "\.\.\/components\/Caption"/);
    assert.match(gallery.code, /<Caption label=\{"East wing"\} highlighted=\{true\}>\{"Works"\}/);
    assert.deepEqual(gallery.preview.dependencies.sort(), [component, include]);
    assert.equal(gallery.preview.entry?.sites[0].componentPath, component);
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

    for (const file of plan.files) {
        assert.equal(await readFile(join(project.root, file.path), 'utf8'), file.code);
        assert.equal((await buildPreview(project, file.path)).version, file.preview.version);
    }

    await assert.rejects(
        reviewFiles(project, { ...note, component: 'src/components/Artwork.jsx' }),
        SourceConflict,
    );
    assert.equal(
        unusedNames({ ...note, component }, [component]).component,
        'src/components/Artwork2.tsx',
    );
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
        (await frameFiles(project, structure, page)).get(join(project.root, component)),
        output.code,
    );
    await assert.rejects(frameFiles(project, structure, 'src/pages/One.vue'));
    label.fill = '#123456;}body{display:none}';
    await assert.rejects(reviewFiles(project, { ...note, component, frame }));
    label.fill = '#123456';
    item.source.path = project.name + '/src/components/Caption.vue';
    await assert.rejects(reviewFiles(project, { ...note, component, frame }));
});

test('JSX templates and MCP exports work without TS syntax and preserve draft filenames', async (context) => {
    const project = await fixture(context);
    const spec = { ...note, component: 'src/components/Note.jsx', page: 'src/pages/Page.jsx' };
    const plan = await reviewFiles(project, spec);

    for (const file of plan.files) {
        parse(file.code, { sourceType: 'module', plugins: ['jsx'] });
    }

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
    await assert.rejects(reviewFiles(project, { ...note, page, include }), /required prop/);
    await assert.rejects(
        reviewFiles(project, { ...note, page, include, values: { label: 'X', onClick: 'x' } }),
    );
    await assert.rejects(
        reviewFiles(project, { ...note, page, component: 'src/components/Note.vue' }),
    );
    await assert.rejects(
        reviewFiles(project, { ...note, page, include: 'src/components/Other.vue' }),
    );
    await assert.rejects(reviewFiles(project, { ...note, page: '../pages/Other.tsx' }));
    await assert.rejects(reviewFiles(project, { ...note, component, accent: 'red" + run()' }));
});

test('a created component can be reviewed and inserted into a saved React page', async (context) => {
    const project = await fixture(context);
    await writeFile(
        join(project.root, page),
        'export default function Gallery() {return <main><p>Gallery</p></main>}',
    );
    const { layers, version } = await insertionTargets(project, page);
    const id = layers.find((layer) => layer.inside)!.id;
    const spec = {
        ...note,
        component,
        insert: { path: page, version, id, placement: 'inside' as const },
    };
    const plan = await reviewFiles(project, spec);
    assert.ok(plan.baseline);
    assert.match(plan.files[1].code, /<Artwork\s*\/>/);
    await createFiles(project, spec, plan.fingerprint, () => true, undefined, project.root);
    assert.equal(await readFile(join(project.root, page), 'utf8'), plan.files[1].code);
});

test('recovery can resolve an extensionless import after the component was already published', async (context) => {
    const project = await fixture(context);
    const spec = { ...note, component, page };
    const plan = await reviewFiles(project, spec);
    const script = `
        import {createFiles} from './src/server/newFiles.ts';
        const project = ${JSON.stringify(project)};
        await createFiles(project, ${JSON.stringify(spec)}, "${plan.fingerprint}", () => true,
            async () => process.exit(79), project.root);
    `;
    assert.throws(
        () =>
            execFileSync(process.execPath, ['--input-type=module', '-e', script], {
                stdio: 'pipe',
            }),
        (error: unknown) => error instanceof Error && 'status' in error && error.status === 79,
    );
    const pending = await pendingCreation(project, project.root);
    assert.deepEqual(
        pending?.files.map((file) => file.state),
        ['created', 'ready'],
    );
    await recoverCreation(project, project.root, plan.fingerprint, 'finish', () => true);

    for (const file of plan.files) {
        assert.equal(await readFile(join(project.root, file.path), 'utf8'), file.code);
    }
});
