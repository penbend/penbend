import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '@babel/parser';

import { reactComponent } from '../src/frameworks/react/inspect.ts';
import { instrumentReact, markReactPropText } from '../src/frameworks/react/instrument.ts';
import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { utilitiesFor } from './tailwindClasses.ts';

function jsx(source: string): ReturnType<typeof parse> {
    return parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
}

test('React reads aliased props and children only on the requested export', () => {
    const source = `
        interface Props { label: string; count?: number; children: React.ReactNode; onClick: () => void }
        export function Card({label: title, count = -1, children: content, ...rest}: Props) {
            return <article {...rest} ref={ref}><h2>{title}</h2><p>{content}</p></article>
        }
        export default function Other(props: Props) { return <p>{props.label}</p> }
    `;
    assert.equal(reactComponent(source)?.name, 'default');
    assert.equal(reactComponent(source, 'Unknown'), undefined);
    const card = reactComponent(source, 'Card');
    assert.equal(card?.children, true);
    assert.deepEqual(card?.fields, [
        { key: 'label', kind: 'string', required: true },
        { key: 'count', kind: 'number', initial: -1, required: false },
    ]);
    const code = markReactPropText(source, 'Card');
    jsx(code);
    assert.match(code, /window\.\$canvasRoot\(<article/);
    assert.match(code, /<h2 data-canvas-scope=\{'[a-z0-9]+:0'\} data-canvas-prop="label">/);
    assert.match(code, /<p data-canvas-scope=\{'[a-z0-9]+:1'\} data-canvas-prop="children">/);
    assert.ok(code.endsWith(source.slice(source.indexOf('export default'))));
    const both = markReactPropText(source, new Set(['default', 'Card']));
    jsx(both);
    assert.equal(both.match(/window\.\$canvasRoot/g)?.length, 2);
    assert.match(
        both,
        /<p data-canvas-scope=\{'[a-z0-9]+:0'\} data-canvas-prop="label">\{window\.\$canvasText\([^{}]+props\.label\)\}<\/p>/,
    );
    const { entry } = instrumentReact(source);
    assert.equal(entry.elements[0].texts?.[0].prop, 'label');
    assert.equal(entry.slots, undefined);
    assert.ok(! entry.elements[0].tree?.duplicateBlocked);
    const projected = instrumentReact(
        'export const A = props => <div>Before {props.children}</div>',
    );
    assert.deepEqual(projected.entry.slots, { default: '' });
    assert.match(projected.code, /data-canvas-prop="children"/);
});

test('an opened component numbers its layers like its own preview', () => {
    const source = `
        import Badge from './Badge';
        export default function List({ items, title, look, ...rest }) {
            return <ul {...rest}><b style={look}>{title}</b><Badge />
                {items.map((item) => <li key={item.id}>{item.name}</li>)}<p>End</p></ul>;
        }
    `;
    const code = markReactPropText(source);
    jsx(code);
    const layers = targets(instrumentReact(source).entry).map((site) => site.name);
    assert.deepEqual(layers, ['Badge', 'li', 'p']);
    assert.match(code, /window\.\$canvasUse\('[a-z0-9]+:0', <Badge \/>, "Badge"\)/);
    assert.match(code, /<li [^<]+scope=\{window\.\$canvasItem\('[a-z0-9]+:1', item\.id\)\}>/);
    assert.match(code, /<p data-canvas-scope=\{'[a-z0-9]+:2'\}>/);

    // The page still needs the root and the text of the elements that are not a layer.
    assert.match(code, /window\.\$canvasRoot\(<ul \{\.\.\.rest\}>/);
    assert.match(code, /<b style=\{look\} data-canvas-prop="title">/);
});

test('JSX wraps preview sites only, preserves imports and tracks stable selection and structure', () => {
    const source = `
        import { Notice as Card } from './Notice';
        import Icon from './Icon';
        export const Home = () => <main><Card><Icon /></Card>{show && <p>Alert</p>}<section><b id="a">Last</b></section></main>;
    `;
    const { entry, code, imports } = instrumentReact(source);
    jsx(code);
    assert.equal(entry.framework, 'react');
    assert.equal(entry.source, source);
    assert.equal(imports.get('Card'), './Notice');
    assert.deepEqual(
        entry.sites.map((site) => site.importName),
        ['Notice', 'default'],
    );
    const [main, card, icon, conditional, section, bold] = targets(entry);
    assert.ok(code.includes('window.$canvasNode("' + card.id + '", <Card>'));
    assert.equal(main.tree?.parent, -1);
    assert.equal(main.tree?.childCount, 3);
    assert.equal(icon.selectionParent, card.id);
    assert.equal(icon.slot, 'default');
    assert.equal(icon.tree, undefined);
    assert.equal(conditional.selectionParent, main.id);
    assert.equal(conditional.tree, undefined);
    assert.equal(section.tree?.index, 2);
    assert.equal(section.tree?.parent, main.start);
    assert.equal(section.tree?.close, source.indexOf('</section>'));
    assert.ok(section.tree?.duplicateBlocked);
    assert.equal(bold.selectionParent, section.id);
    const ids = targets(entry).map((site, index) => ({ name: site.name, id: 'n' + index }));
    const revised = instrumentReact(source.replace('Last', 'New'), undefined, ids);
    assert.equal(revised.entry.elements.at(-1)?.selectionParent, 'n4');
    assert.throws(() => instrumentReact(source, undefined, ids.slice(1)), /match layers/);
});

test('nested JSX literal edits preserve dynamic props, events and adjacent source ranges', () => {
    const source = `import Card from './Card'
        export default () => <div><Card active count={2} label="A" hint={caption} onClick={() => action(1)}>Start</Card><p>{'Old'}</p></div>`;
    const { entry } = instrumentReact(source);
    const [root, card, paragraph] = targets(entry);
    card.props = {
        active: 'boolean',
        count: 'number',
        label: 'string',
        hint: 'string',
        extra: 'string',
    };
    const { code, changes } = patchEntry(entry, {
        [root.id]: { 'padding-top': '2px' },
        [card.id]: {
            $text: 'One < Two & {x}',
            active: false,
            count: -3,
            label: '"<&',
            extra: 'more',
        },
        [paragraph.id]: { $text: '"</p>{surprise}"' },
    });
    jsx(code);
    assert.ok(code.includes('<div style={{ paddingTop: "2px" }}>'));
    assert.ok(
        code.includes(
            'active={false} count={-3} label="&quot;&lt;&amp;" hint={caption} onClick={() => action(1)} extra="more"',
        ),
    );
    assert.ok(code.includes('One &lt; Two &amp; &#123;x&#125;</Card>'));
    assert.ok(! code.includes('$canvas'));
    assert.deepEqual(
        changes.map((change) => change.id),
        [root.id, card.id, paragraph.id],
    );
    assert.throws(() => patchEntry(entry, { [card.id]: { hint: 'Ignore' } }), /dynamic/);
    assert.throws(() => patchEntry(entry, { [card.id]: { onClick: 'Ignore' } }), /dynamic/);
    assert.throws(() => patchEntry(entry, { [card.id]: { count: 'one' } }), /Unsupported/);
    assert.throws(() => patchEntry(entry, { [card.id]: { count: Infinity } }), /Unsupported/);
    assert.throws(() => patchEntry(entry, { stale: {} }), /source changed/);
});

test('React styles and Tailwind classes merge without rewriting untouched values', async () => {
    const source = `export default function App() {
        return <section className={'p-2 flex'} style={{ padding: 8, /* keep */ backgroundColor: 'var(--brand)', }}>
            <div>Text &amp; more</div>
        </section>
    }`;
    const { entry } = instrumentReact(source, await utilitiesFor(source));
    const [section, child] = entry.elements;
    assert.equal(section.element?.style?.value, 'padding: 8; background-color: var(--brand);');
    const { code } = patchEntry(entry, {
        [section.id]: { 'background-color': '#abcdef', 'font-size': '20px', 'tw-display': 'grid' },
        [child.id]: { 'tw-display': 'flex', color: '#ffffff', $text: 'New' },
    });
    jsx(code);
    assert.ok(code.includes('className="p-2 grid"'));
    assert.ok(
        code.includes('padding: 8, /* keep */ backgroundColor: "#abcdef", fontSize: "20px",'),
    );
    assert.ok(code.includes('<div style={{ color: "#ffffff" }} className="flex">New</div>'));
    assert.throws(
        () => patchEntry(entry, { [section.id]: { color: 'rgb(0,0,0)' } }),
        /Unsupported style/,
    );
    assert.throws(
        () => patchEntry(entry, { [section.id]: { 'tw-display': 'unknown' } }),
        /Unsupported Tailwind/,
    );
});

test('dynamic bindings and repeated expressions cannot be replaced by source edits', () => {
    const source = `import Card from './Card'
        export default ({title = 'Title'}) => <>
            <Card {...props} />
            <h1 style={{...theme}}>Heading</h1>
            <b style={style}>Bold</b>
            <span className={classes}>{title}</span>
            <p>{list.map(item => <i>{item}</i>)}</p>
        </>`;
    const { entry, code } = instrumentReact(source);
    jsx(code);
    assert.deepEqual(
        targets(entry).map((site) => site.name),
        ['Card', 'span', 'p'],
    );
    assert.match(
        code,
        /list\.map\(item => <i>\{window\.\$canvasText\([^{}]+ item, [^{}]+\)\}<\/i>\)/,
    );

    for (const site of entry.elements) {
        assert.throws(() => patchEntry(entry, { [site.id]: { $text: 'No' } }), /Unsupported text/);
        assert.throws(() => patchEntry(entry, { [site.id]: { 'tw-p': 'p-2' } }), /no editable/);
    }
});

test('React resolves local FC annotations, PropsWithChildren, memo and forwardRef without invoking them', () => {
    const source = `
        import React, { memo as wrap } from 'react';
        interface Props { label: string; selected?: boolean }
        const Button: React.FC<React.PropsWithChildren<Props>> = ({ label, children }) =>
            <button><strong>{label}</strong>{children}</button>;
        export default wrap(Button);
    `;
    const { entry } = instrumentReact(source);
    assert.deepEqual(entry.slots, { default: '' });
    assert.equal(entry.elements[1].texts?.[0].prop, 'label');
    assert.deepEqual(
        reactComponent(source)?.fields.map((field) => field.key),
        ['label', 'selected'],
    );
    const field = `
        import * as R from 'react';
        type Props = { hint: string };
        export const Field = R.memo(R.forwardRef<HTMLLabelElement, Props>((props, ref) =>
            <label ref={ref}>{props.hint}</label>));
    `;
    assert.equal(reactComponent(field)?.fields[0].key, 'hint');
    assert.equal(instrumentReact(field).entry.elements[0].name, 'label');
    assert.equal(
        instrumentReact('export default unknown(() => <p>Unsafe</p>)').entry.elements.length,
        0,
    );
});

test('React preview reads one draft before early returns and keeps directives and concise arrows valid', () => {
    const source = `export default function Page({ hidden }) {
        "use memo"
        const __penbendDraft = 'label'
        if (hidden) return null
        return <article><span>{__penbendDraft}</span></article>
    }`;
    const { entry, code } = instrumentReact(source);
    jsx(code);
    assert.equal(entry.source, source);
    assert.equal(code.match(/window\.useCanvasDraft\(\)/g)?.length, 1);
    assert.ok(code.indexOf('"use memo"') < code.indexOf('window.useCanvasDraft()'));
    assert.ok(code.indexOf('window.useCanvasDraft()') < code.indexOf('if (hidden)'));

    for (const body of ['<div />', '((<main><div /></main>))', 'visible && <section />']) {
        const arrow = instrumentReact('export const Card = () => ' + body);
        jsx(arrow.code);
        assert.equal(arrow.code.match(/window\.useCanvasDraft\(\)/g)?.length, 1);
    }
});
