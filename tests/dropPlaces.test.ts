import assert from 'node:assert/strict';
import test from 'node:test';

import { dropTarget, type DropTarget } from '../src/editor/canvas/templateDrag.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { type EntrySource, targets } from '../src/frameworks/shared/nested.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const script = `<script setup>
import { Link } from 'kit';
import Card from './Card.vue';
import Stack from './Stack.vue';
</script>
`;

const imports = {
    names: new Map([['web/New.vue', 'New']]),
    images: new Map<string, string>(),
    // The planner of the server adds the import.
    sync: (code: string) =>
        code.includes('<template>') ? code : 'import New from \'./New\';' + code,
};

function vue(body: string): string {
    return script + '<template>' + body + '</template>';
}

function react(body: string): string {
    return `import Card from './Card'; import Stack from './Stack';
        export default function Page({ rows, open }) { return ${body} }`;
}

function read(source: string): EntrySource {
    return (source.includes('<template>') ? instrumentEntry : instrumentReact)(source).entry;
}

// Each layer with the places that take a new component: before, after or inside.
function places(source: string): Record<string, string> {
    return Object.fromEntries(
        targets(read(source)).map(({ name, place }) => [
            name,
            [
                place?.before && 'before',
                place?.after && 'after',
                place?.close !== undefined && 'inside',
            ]
                .filter(Boolean)
                .join(' '),
        ]),
    );
}

// The code after a drop next to a layer or in it.
function insert(source: string, name: string, placement: 'before' | 'after' | 'inside'): string {
    const site = targets(read(source)).find((item) => item.name === name)!;
    const step = { kind: 'component' as const, id: site.id, path: 'web/New.vue', placement };
    const { source: code } = restructure(
        source,
        [step],
        undefined,
        imports,
        undefined,
        ! source.includes('<template>'),
    ).entry;

    return code.replace(script, '');
}

test('a component of the project takes more contents, and so does each layer in it', () => {
    const source = vue('<Stack><Card><p>One</p></Card><Card title="Two" /></Stack>');
    assert.deepEqual(places(source), {
        Stack: 'inside',
        Card: 'before after',
        p: 'before after',
    });
    assert.equal(
        insert(source, 'Stack', 'inside'),
        '<template><Stack><Card><p>One</p></Card><Card title="Two" /><New /></Stack></template>',
    );
    assert.equal(
        insert(source, 'p', 'before'),
        '<template><Stack><Card><New /><p>One</p></Card><Card title="Two" /></Stack></template>',
    );
    assert.equal(
        places(vue('<main><Link href="/"><img src="a.png"></Link></main>')).img,
        'before after',
    );
});

test('a table takes a component only in its cells', () => {
    const table =
        '<table><thead><tr><th><span>Plan</span></th></tr></thead><tbody><tr><td><div>1</div></td></tr></tbody></table>';
    const expected = {
        table: '',
        thead: '',
        tbody: '',
        tr: '',
        th: 'inside',
        td: 'inside',
        span: 'before after',
        div: 'before after inside',
    };
    assert.deepEqual(places(vue(table)), expected);
    assert.deepEqual(places(react(table)), expected);
    assert.equal(places(vue('<main>' + table + '</main>')).table, 'before after');
});

test('a list and a text keep their own children', () => {
    for (const make of [vue, react]) {
        assert.deepEqual(places(make('<main><ul><li>One</li></ul><p>A <b>word</b></p></main>')), {
            main: 'inside',
            ul: 'before after',
            li: 'inside',
            p: 'before after',
            b: '',
        });
        // A link or a button with layers is a box, and one with only a text is not.
        assert.equal(places(make('<main><a><b>1</b></a></main>')).a, 'before after inside');
        assert.equal(places(make('<main><a>Home</a></main>')).a, 'before after');
    }
});

test('a new component never comes between two parts of one condition', () => {
    const source = vue(
        '<main><p v-if="a">1</p><b v-else-if="b">2</b><i v-else>3</i><div v-if="c"><u>4</u></div></main>',
    );
    assert.deepEqual(places(source), {
        main: 'inside',
        p: 'before',
        b: '',
        i: 'after',
        div: 'before after inside',
        u: 'before after',
    });
    assert.deepEqual(
        places(react('<main>{open && <p><b>1</b></p>}{open ? <div>1</div> : <i>2</i>}</main>')),
        {
            main: 'inside',
            p: '',
            b: '',
            div: 'inside',
            i: '',
        },
    );
});

test('a row of a list takes a component in each row', () => {
    const source = vue(
        '<main><section v-for="row in rows" :key="row.id"><p>1</p></section></main>',
    );
    assert.deepEqual(places(source), { main: 'inside', section: 'inside', p: 'before after' });
    assert.match(insert(source, 'p', 'after'), /<p>1<\/p><New \/><\/section>/);
    const template = '<template v-for="row in rows" :key="row.id"><td><p>1</p></td></template>';
    assert.equal(places(vue(`<table><tbody><tr>${template}</tr></tbody></table>`)).td, 'inside');
    assert.equal(
        places(react('<main>{rows.map((row) => <div key={row.id}><p>1</p></div>)}</main>')).p,
        'before after',
    );
});

test('a component with one child keeps one child', () => {
    assert.deepEqual(places(vue('<main><Transition><div><p>1</p></div></Transition></main>')), {
        main: 'inside',
        div: 'inside',
        p: 'before after',
    });
    assert.equal(
        places(vue('<main><div v-html="text" /><div v-text="text"></div></main>')).div,
        'before after',
    );
});

test('a slot with a name takes a component next to its layers', () => {
    const source = vue(
        '<Card><template #actions><b>1</b></template><template #default><i>2</i></template></Card>',
    );
    assert.deepEqual(places(source), { Card: 'inside', b: 'before after', i: 'before after' });
    assert.match(insert(source, 'b', 'after'), /<b>1<\/b><New \/><\/template>/);
    assert.match(insert(source, 'Card', 'inside'), /<i>2<\/i><New \/><\/template><\/Card>/);
});

test('a slot with a condition takes a component', () => {
    const source = vue('<Card><template v-if="open" #default><b>1</b></template></Card>');
    assert.deepEqual(places(source), { Card: 'inside', b: 'before after' });
    assert.match(insert(source, 'Card', 'inside'), /<b>1<\/b><New \/><\/template>/);
});

test('React takes a component in the contents of another one', () => {
    const source = react('<Stack><Card><p>One</p></Card><Card title="Two" /></Stack>');
    assert.deepEqual(places(source), { Stack: 'inside', Card: 'before after', p: 'before after' });
    assert.match(insert(source, 'Stack', 'inside'), /<Card title="Two" \/><New \/><\/Stack>/);
    // A function gives the contents, so there is no place to write.
    assert.equal(places(react('<Stack>{(item) => item}</Stack>')).Stack, '');
});

type Box = [string, number, number, number, number, string?];

function drop(source: string, boxes: Box[], x: number, y: number): DropTarget | undefined {
    const entry = read(source);
    const sites = targets(entry);

    function idOf(text: string): string {
        const [name, row] = text.split('~');
        const id = sites.find((site) => site.name === name)!.id;

        return row ? id + '~' + row : id;
    }

    const views = boxes.map(([name, left, top, w, h, parent]) => ({
        id: idOf(name),
        x: left,
        y: top,
        w,
        h,
        parentId: parent && idOf(parent),
    }));

    return dropTarget(entry, views, { path: 'web/New.vue' }, { x, y });
}

test('a pointer on a layer that takes nothing finds the layer around it', () => {
    const source = vue(
        '<main><p>A <b>word</b></p><table><tbody><tr><td>1</td></tr></tbody></table></main>',
    );
    const boxes: Box[] = [
        ['main', 0, 0, 400, 300],
        ['p', 0, 0, 400, 40, 'main'],
        ['b', 100, 10, 60, 20, 'p'],
        ['table', 0, 60, 400, 200, 'main'],
        ['tbody', 0, 60, 400, 200, 'table'],
        ['tr', 0, 60, 400, 200, 'tbody'],
        ['td', 0, 60, 200, 200, 'tr'],
    ];
    const names = new Map(targets(read(source)).map((site) => [site.id, site.name]));

    function at(x: number, y: number): string | undefined {
        const target = drop(source, boxes, x, y);

        return target && target.placement + ' ' + names.get(target.id);
    }

    assert.equal(at(120, 15), 'before p');
    assert.equal(at(100, 160), 'inside td');
    // The empty part of the row belongs to the table.
    assert.equal(at(300, 240), 'after table');
});

test('a drop in one row names the layer of the template', () => {
    const source = vue('<main><div v-for="row in rows" :key="row.id"><p>1</p></div></main>');
    const boxes: Box[] = [
        ['main', 0, 0, 400, 200],
        ['div~s1', 0, 0, 400, 100, 'main'],
        ['p~s1', 0, 20, 400, 40, 'div~s1'],
        ['div~s2', 0, 100, 400, 100, 'main'],
        ['p~s2', 0, 120, 400, 40, 'div~s2'],
    ];
    const target = drop(source, boxes, 200, 155);
    assert.equal(target?.placement, 'after');
    assert.equal(target?.repeated, true);
    assert.deepEqual(target?.marker, { x: 0, y: 160, w: 400, h: 0 });
    assert.doesNotMatch(target!.id, /~/);
    assert.match(
        restructure(source, target!.steps, undefined, imports).entry.source,
        /<p>1<\/p><New \/><\/div>/,
    );
});
