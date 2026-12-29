import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';

import { findComponents, groupComponents } from '../src/core/componentList.ts';
import { empty, type Layer } from '../src/core/model.ts';
import { joinParts } from '../src/editor/review/parts.ts';
import { rebaseDrafts } from '../src/editor/review/rebase.ts';
import { planReactImports } from '../src/frameworks/react/imports.ts';
import { reactComponents } from '../src/frameworks/react/inspect.ts';
import { instrumentReact, markReactPropText } from '../src/frameworks/react/instrument.ts';
import { componentIn, type NestedValues, patchEntry } from '../src/frameworks/shared/nested.ts';
import { inspectFile } from '../src/frameworks/shared/scan.ts';
import { componentKey } from '../src/frameworks/shared/structure.ts';
import { projectTool } from '../src/mcp/project.ts';

const source = `import * as React from 'react';
import { Slot } from './slot';

const CardContext = React.createContext(null);
const SIZES = { small: 1 };
const Portal = Slot.Portal;

function CardTitle({ title = 'Title' }) {
    return <h3 style={{ color: 'red' }}>{title}</h3>;
}

function Card({ children }) {
    return <section style={{ color: 'red' }}><CardTitle />{children}</section>;
}

const CardFooter = React.memo(({ note = 'Note' }: { note?: string }) => (
    <footer style={{ color: 'red' }}><b>Footer</b>{note}</footer>
));

export { Card, CardContext, CardFooter, CardTitle, Portal, SIZES };
`;

test('a React file lists each component with markup, and no context, constant or alias', async () => {
    const names = reactComponents(source).map(({ name }) => name);
    assert.deepEqual(names, ['Card', 'CardFooter', 'CardTitle']);

    function namesOf(code: string): string[] {
        return reactComponents(code).map(({ name }) => name);
    }

    const card = 'function Card() { return <p>Card</p>; }';
    assert.deepEqual(namesOf(card + 'export { Card }; export default Card;'), ['default']);
    assert.deepEqual(namesOf(card + 'export { Card }; export default () => <Card />;'), [
        'default',
        'Card',
    ]);
    // A file with one component keeps it, also without markup of its own.
    assert.deepEqual(namesOf('import { Root } from "./x"; export const Dialog = Root;'), [
        'Dialog',
    ]);
    assert.deepEqual(namesOf('export const One = {}; export const Two = [];'), []);

    const entries = await inspectFile('app/components/card.tsx', source);
    assert.deepEqual(
        entries.map(({ exportName, type }) => [exportName, type]),
        [
            ['Card', 'component'],
            ['CardFooter', 'component'],
            ['CardTitle', 'component'],
        ],
    );
    // The other components of a page are no pages.
    const page = 'export default () => <main>Page</main>; export const Row = () => <p>Row</p>;';
    assert.deepEqual(
        (await inspectFile('app/pages/Home.tsx', page)).map(({ type }) => type),
        ['page', 'component'],
    );
});

test('the components of one file stand together in the list', async () => {
    const files = [
        ...(await inspectFile('app/ui/card.tsx', source)),
        ...(await inspectFile('app/ui/input.tsx', 'export const Input = () => <input />;')),
        ...(await inspectFile('app/other/card.tsx', 'export const Card = () => <p />;')),
    ];
    const found = findComponents(files);
    assert.deepEqual(
        found.map(({ label, folder }) => [label, folder]),
        [
            ['Card', 'ui'],
            ['CardFooter', undefined],
            ['CardTitle', undefined],
            ['Input', undefined],
            ['Card', 'other'],
        ],
    );
    assert.deepEqual(
        groupComponents(found).map(({ label, parts }) => [label, parts.map((part) => part.label)]),
        [
            ['Card', ['CardFooter', 'CardTitle']],
            ['Input', []],
            ['Card', []],
        ],
    );
});

test('one build of a file holds the layers of all its components', () => {
    const { entry, code } = instrumentReact(source);
    const layers = entry.elements.map(({ name, id }) => [name, id.split('_')[0]]);
    // The first component keeps the ids that a saved design has.
    assert.deepEqual(layers, [
        ['h3', 'part0'],
        ['section', 'e0'],
        ['footer', 'part1'],
        ['b', 'part2'],
    ]);
    assert.deepEqual(Object.keys(entry.components ?? {}), ['CardFooter', 'CardTitle']);
    assert.deepEqual(componentIn(entry, 'Card').slots, { default: '' });
    assert.equal(componentIn(entry, 'CardTitle').slots, undefined);
    assert.equal(entry.elements[0].texts?.[0].prop, 'title');
    assert.equal(code.match(/window\.useCanvasDraft\("(\w+)"\)/g)?.length, 3);
    const [title, card] = entry.elements;
    const changed = patchEntry(entry, {
        [title.id]: { color: '#0000ff' },
        [card.id]: { color: '#00ff00' },
    }).code;
    assert.match(changed, /<h3 style=\{\{ color: "#0000ff" \}\}>/);
    assert.match(changed, /<section style=\{\{ color: "#00ff00" \}\}>/);

    // A page that uses one of them numbers the layers of the file in the same way.
    const used = markReactPropText(source);
    assert.match(used, /<footer [^>]+data-canvas-scope=\{'\w+:2'\}/);
    assert.match(used, /<b data-canvas-scope=\{'\w+:3'\}/);
    assert.match(used, /<h3 [^>]+data-canvas-scope=\{'\w+:0'\}/);
});

test('a page gets the component of a file that a person chose', async () => {
    const steps = ['CardTitle', 'CardFooter'].map((exportName) => ({
        kind: 'component' as const,
        id: 'e0',
        path: 'card.tsx',
        exportName,
        placement: 'inside' as const,
    }));
    const imports = await planReactImports(
        'export default () => <main />;',
        '/app/Page.tsx',
        steps,
        async (path) => '/app/' + path,
        async () => '/app/card.tsx',
        () => source,
    );
    assert.deepEqual(
        steps.map((step) => imports?.names.get(componentKey(step))),
        ['CardTitle', 'CardFooter'],
    );
    assert.match(
        imports!.sync('export default () => <main><CardTitle /><CardFooter /></main>;', [
            { name: 'CardTitle' },
            { name: 'CardFooter' },
        ]),
        /import \{ CardTitle \} from "\.\/card";\nimport \{ CardFooter \} from "\.\/card";/,
    );
});

function draft(id: string, exportName: string, nested: NestedValues): Layer {
    const source = { path: 'app/card.tsx', vite: 'app', exportName, nested };

    return { id, name: exportName, kind: 'vue', x: 0, y: 0, w: 1, h: 1, source } as Layer;
}

test('one review has the changes of all components of a file', () => {
    const drafts = [
        draft('a', 'Card', { e0_1: { color: '#000000' } }),
        draft('b', 'CardTitle', { part0_1: { color: '#0000ff' } }),
        // Another draft of the same component stays a choice of its own.
        draft('c', 'Card', { e0_1: { color: '#ffffff' } }),
        draft('d', 'CardFooter', { part1_1: { color: '#00ff00' } }),
    ];
    assert.deepEqual(
        joinParts(drafts).map(({ id, source }) => [id, Object.keys(source!.nested!)]),
        [
            ['a', ['e0_1', 'part0_1', 'part1_1']],
            ['c', ['e0_1']],
        ],
    );
    // The design itself does not change.
    assert.deepEqual(Object.keys(drafts[0].source!.nested!), ['e0_1']);
});

test('an applied change also leaves the draft of the other component', () => {
    const { entry: before } = instrumentReact(source);
    const [title, card] = before.elements;
    const edits = { [title.id]: { color: '#0000ff' }, [card.id]: { color: '#00ff00' } };
    const { entry: after } = instrumentReact(patchEntry(before, edits).code);
    const page = empty();
    page.nodes = [
        draft('a', 'Card', { [card.id]: { color: '#00ff00' } }),
        draft('b', 'CardTitle', { [title.id]: { color: '#0000ff', opacity: '0.5' } }),
    ];
    rebaseDrafts(page, 'a', edits, before, after);
    assert.equal(page.nodes[0].source!.nested, undefined);
    assert.deepEqual(page.nodes[1].source!.nested, { [after.elements[0].id]: { opacity: '0.5' } });
});

test('an agent finds and inserts each component of a file', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-parts-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'src/card.tsx'), source);
    await writeFile(
        join(root, 'package.json'),
        '{"name":"app","dependencies":{"react":"*","react-dom":"*"}}',
    );
    await writeFile(
        join(root, 'vite.config.js'),
        'import react from \'@vitejs/plugin-react\'; export default { plugins: [react()] };',
    );
    const page = empty();
    const path = basename(root) + '/src/card.tsx';

    function run(tool: string, input: object = {}): ReturnType<typeof projectTool> {
        return projectTool({ root }, tool, { token: '', path, ...input }, page);
    }

    const { entries } = (await run('list_project_entries')) as { entries: object[] };
    assert.deepEqual(
        entries.map((entry) => ('component' in entry ? entry.component : undefined)),
        ['Card', 'CardFooter', 'CardTitle'],
    );
    const { props } = (await run('inspect_component', { component: 'CardTitle' })) as {
        props: object;
    };
    assert.deepEqual(props, { title: 'string' });
    await run('insert_component');
    await run('insert_component', { component: 'CardTitle' });
    assert.deepEqual(
        page.nodes.map(({ name, source }) => [name, source!.exportName]),
        [
            ['Card', 'Card'],
            ['CardTitle', 'CardTitle'],
        ],
    );
    await assert.rejects(run('inspect_component', { component: 'Missing' }), /component/);
});
