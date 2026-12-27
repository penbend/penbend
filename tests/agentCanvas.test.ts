import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, empty, type Page } from '../src/core/model.ts';
import { edit, type EditResult, finalize, type Input, read } from '../src/mcp/canvas.ts';
import { registry, validate } from '../src/mcp/tools.ts';

interface Fixture {
    page: Page;
    doc: { active: string; canvases: { id: string; name: string; page: Page }[] };
    run: (name: string, currentInput: Input) => Promise<EditResult>;
}

function fixture(): Fixture {
    const page = empty();
    const canvas = 'playground';
    const document = { active: canvas, canvases: [{ id: canvas, name: 'Main', page }] };

    function run(name: string, currentInput: Input): Promise<EditResult> {
        const tool = registry.find((tool) => tool.name === name)!;
        const input = { canvas, version: 1, ...currentInput };
        validate(tool.inputSchema, input);

        return edit(document, name, input);
    }

    return { page, doc: document, run };
}

test('Tool schemas reject extra fields, invalid geometry and out-of-scope batch actions', async () => {
    assert.equal(new Set(registry.map((tool) => tool.name)).size, registry.length);
    const { run } = fixture();
    assert.throws(() => run('add_layer', { kind: 'rect', source: {} }));
    assert.throws(() => run('edit_layer', { id: 'layer1', w: -2 }));
    await assert.rejects(
        run('apply_batch', { operations: [{ tool: 'get_project_source', args: { path: 'x' } }] }),
    );
    await assert.rejects(
        run('apply_batch', {
            operations: [{ tool: 'add_layer', args: { kind: 'frame', parent: '$0' } }],
        }),
    );
});
test('Batches build nested layouts with responsive styles, linked tokens and editable Vue output', async () => {
    const { page, doc: document, run } = fixture();
    const { results } = await run('apply_batch', {
        operations: [
            { tool: 'add_layer', args: { kind: 'frame', layout: 'row', name: 'Hero' } },
            { tool: 'add_layer', args: { kind: 'text', text: 'Enter', parent: '$0' } },
            { tool: 'set_metric_token', args: { token: 'space-md', value: 16 } },
            { tool: 'bind_token', args: { id: '$0', property: 'gap', token: 'space-md' } },
            {
                tool: 'set_breakpoint',
                args: { id: '$0', breakpoint: 'mobile', style: { layout: 'column' } },
            },
            { tool: 'set_metric_token', args: { token: 'space-md', value: 22 } },
        ],
    });
    finalize(document);
    assert.ok(results?.[0].id);
    const id = results[0].id;
    const canvas = document.active;
    assert.equal(page.nodes[0].gap, 22);
    assert.equal(page.nodes[1].parent, id);
    assert.equal(
        read(document, 'get_layer_styles', { canvas, id, breakpoint: 'mobile' }).css?.[
            'flex-direction'
        ],
        'column',
    );
    assert.match(read(document, 'export_vue', { canvas, id }).vue!, /Enter/);
    await assert.rejects(run('delete_token', { token: 'space-md' }));
    await run('set_locked', { id, locked: true });
    await assert.rejects(run('set_text_content', { id: results[1].id, text: 'Locked' }));
    await run('set_locked', { id, locked: false });
    await run('duplicate_layer', { id, dx: 50 });
    assert.equal(page.nodes.length, 4);
    await run('delete_layer', { id });
    assert.equal(page.nodes.length, 2);
});
test('An agent can give a layer the same CSS as the inspector, and only that', async () => {
    const { page, run } = fixture();
    await run('set_color_token', { token: 'shade', value: '#00000033' });
    const { id } = await run('add_layer', {
        kind: 'rect',
        styles: { 'box-shadow': '0px 2px 6px 0px var(--shade)', 'mix-blend-mode': 'multiply' },
    });
    assert.deepEqual(page.nodes[0].styles, {
        'box-shadow': '0px 2px 6px 0px var(--shade)',
        'mix-blend-mode': 'multiply',
    });
    await assert.rejects(run('delete_token', { token: 'shade' }), /still in use/);
    await run('edit_layer', { id, alt: 'A box', styles: { 'box-shadow': 'none', opacity: '0.5' } });
    assert.deepEqual(page.nodes[0].styles, { 'mix-blend-mode': 'multiply' });
    assert.equal(page.nodes[0].alt, 'A box');
    assert.equal(page.nodes[0].opacity, 50);
    await run('delete_token', { token: 'shade' });

    for (const styles of [
        { 'background-image': 'url(https://example.com/x.png)' },
        { position: 'fixed' },
        { filter: 'url(#x)' },
        { 'box-shadow': '0px 0px 0px 0px var(--unknown)' },
    ]) {
        await assert.rejects(run('edit_layer', { id, styles }));
    }
});
test('Static HTML becomes layers, and executable markup and remote addresses stay out', async () => {
    const { page, doc, run } = fixture();
    const result = await run('write_html', {
        html:
            '<section style="display:flex;gap:12px" onclick="steal()"><span style="color:#124056">Studio</span>' +
            '<script>steal()</script><a href="javascript:steal()">Go</a>' +
            '<img src="https://example.com/x.png" alt="Room">' +
            '<div style="background:url(https://example.com/y.png)" class="box">{{ steal() }}</div></section>',
    });
    finalize(doc);
    const [section, studio, link, , image] = page.nodes;
    assert.equal(section.layout, 'row');
    assert.equal(studio.parent, result.id);
    assert.equal(studio.text, 'Studio');
    assert.equal(studio.fill, '#124056');
    assert.equal(link.tag, 'a');
    assert.deepEqual([image.kind, image.alt], ['image', 'Room']);
    // The text of a page is not code.
    assert.equal(page.nodes.at(-1)!.text, '{{ steal() }}');
    assert.doesNotMatch(
        JSON.stringify(page).replace('{{ steal() }}', ''),
        /steal|example\.com|onclick|javascript|script/,
    );
    const report = result.changed!.join('\n');

    for (const part of ['onclick', 'script', 'href', 'src', 'background', 'class']) {
        assert.match(
            report,
            new RegExp(part + '.* was left out on ' + '|' + part + '.* was left out'),
        );
    }

    assert.match(report, new RegExp('onclick was left out on ' + section.id));
});

test('HTML keeps every style that a layer can store', async () => {
    const { page, doc, run } = fixture();
    const { changed } = await run('write_html', {
        html:
            '<div data-name="Card" style="box-sizing:border-box;margin:0;width:200px;padding:12px 16px;' +
            'border:1px solid #ddd;border-radius:0.5rem;box-shadow:0 2px 6px rgba(0,0,0,.2);' +
            'background:white;font-family:Inter, sans-serif">' +
            '<div data-name="Line" style="width:100%;border-bottom:2px dashed hsl(0 100% 50%);filter:blur(2px)"></div>' +
            '<div data-name="Sky" style="height:40px;background:linear-gradient(90deg, #ff0000 0%, #0000ff 100%)"></div>' +
            '<p style="line-height:1.5;font-weight:bold;text-decoration:underline">Hi <strong>you</strong></p></div>',
    });
    finalize(doc);
    const named = Object.fromEntries(page.nodes.map((layer) => [layer.name, layer]));
    const { Card: card, Line: line, Sky: sky, p: text } = named;
    assert.equal(card.w, 200);
    assert.deepEqual(card.insets, [12, 16, 12, 16]);
    assert.deepEqual([card.stroke, card.border, card.radius], [1, '#dddddd', 8]);
    assert.equal(card.fill, '#ffffff');
    assert.match(card.styles!['box-shadow'], /^0px 2px 6px 0px #00000033$/);
    assert.equal(line.widthMode, 'fill');
    assert.deepEqual(line.styles, {
        'border-width': '0px 0px 2px 0px',
        'border-style': 'dashed',
        filter: 'blur(2px)',
    });
    assert.equal(line.border, '#ff0000');
    assert.match(sky.styles!['background-image'], /^linear-gradient\(/);
    assert.deepEqual(
        [text.text, text.font, text.weight, text.lineHeight, text.decoration],
        ['Hi you', 'Inter, sans-serif', 700, 24, 'underline'],
    );
    // Only the bold word lost something.
    assert.deepEqual(changed, ['strong became plain text on ' + text.id]);
});

test('HTML that a layer cannot store becomes the closest layer, with one report', async () => {
    const { page, doc, run } = fixture();
    const { changed } = await run('write_html', {
        html:
            '<ul style="position:fixed;top:0;grid-template-columns:200px 1fr"><li>One</li><li>Two</li></ul>' +
            '<input placeholder="Search" style="border:1px solid #000"><p style="color:nocolor;width:50%">Text',
    });
    finalize(doc);
    assert.deepEqual(
        page.nodes.map(({ kind, text }) => (kind === 'text' ? text : kind)),
        ['frame', 'One', 'Two', 'frame', 'Search', 'Text'],
    );
    const [list, one, two, field, , text] = page.nodes.map((layer) => layer.id);
    assert.deepEqual(changed, [
        'ul became div on ' + list,
        'position: fixed was left out on ' + list,
        'top: 0 was left out on ' + list,
        'grid-template-columns: 200px 1fr was left out on ' + list,
        'li became div on ' + one + ', ' + two,
        'input became div on ' + field,
        'color: nocolor was left out on ' + text,
        'width: 50% became fill on ' + text,
    ]);
});

test('A hidden element becomes a hidden layer', async () => {
    const { page, run } = fixture();
    await run('write_html', {
        html: '<p hidden>One</p><p style="display:none">Two</p><div hidden style="padding:4px">Three</div><p>Four</p>',
    });
    assert.deepEqual(
        page.nodes.filter((layer) => ! layer.parent).map((layer) => !! layer.hidden),
        [true, true, true, false],
    );
});

test('Only HTML without any layer, or with too many, gives an error', async () => {
    const { page, run } = fixture();
    await assert.rejects(run('write_html', { html: '<script>x()</script>' }), /script/);
    await assert.rejects(run('write_html', { html: ' <!-- Nothing --> ' }), /HTML/);
    await assert.rejects(
        run('write_html', { html: '<div>'.repeat(31) + '</div>'.repeat(31) }),
        /30/,
    );
    await assert.rejects(run('write_html', { html: '<p>x</p>'.repeat(301) }), /300/);
    assert.ok(page);
});

test('A text without a size follows its content or its parent', async () => {
    const { page, run } = fixture();
    const long = 'A paragraph with more words than fit on one line of this small card';
    const { id } = await run('write_html', {
        html: `<div style="width:200px;padding:16px"><h2>Title</h2><p>${long}</p><button style="padding:8px 12px;background:#111">Continue</button></div>`,
    });
    const [card, title, text, button, label] = page.nodes;
    assert.equal(card.id, id);
    assert.deepEqual([card.widthMode, card.heightMode], ['fixed', 'hug']);

    for (const layer of [title, text]) {
        assert.deepEqual([layer.widthMode, layer.heightMode], ['fill', 'hug']);
        assert.equal(layer.w, 168);
    }

    // The saved size is an estimate, but it knows about the lines.
    assert.ok(text.h > title.h * 2);
    assert.deepEqual([button.widthMode, button.heightMode], ['hug', 'hug']);
    assert.deepEqual([button.items, button.justify], ['center', 'center']);
    assert.deepEqual([label.widthMode, label.heightMode], ['hug', 'hug']);

    const added = await run('add_layer', { kind: 'text', text: long });
    const layer = page.nodes.find((item) => item.id === added.id)!;
    assert.deepEqual([layer.widthMode, layer.heightMode], ['hug', 'hug']);
    const before = layer.w;
    await run('set_text_content', { id: layer.id, text: 'Short' });
    assert.ok(layer.w < before / 4);

    const wide = await run('add_layer', { kind: 'text', text: long, w: 120 });
    const fixed = page.nodes.find((item) => item.id === wide.id)!;
    assert.deepEqual([fixed.w, fixed.widthMode, fixed.heightMode], [120, undefined, 'hug']);
    const box = await run('add_layer', { kind: 'text', text: long, w: 120, h: 20 });
    assert.equal(page.nodes.find((item) => item.id === box.id)!.heightMode, undefined);
});

test('A row that is too narrow gives the rest of its width to the longest text', async () => {
    const { page, run } = fixture();
    await run('write_html', {
        html:
            '<div style="display:flex;gap:12px;width:320px"><img width="48" height="48">' +
            '<div data-name="Texts" style="display:flex;flex-direction:column"><span>Name</span><p>A long description that does not fit next to the picture</p></div></div>',
    });
    const texts = page.nodes.find((layer) => layer.name === 'Texts')!;
    assert.deepEqual([texts.widthMode, texts.w], ['fill', 260]);

    // The texts in it are as wide as their parent, also a text that is in a line elsewhere.
    for (const text of page.nodes.filter((layer) => layer.parent === texts.id)) {
        assert.deepEqual([text.widthMode, text.w], ['fill', 260]);
    }
});

test('A button is as wide as its label, and takes the width in a flex column', async () => {
    const button = '<button style="padding:8px">Save</button>';
    const { page, run } = fixture();
    await run('write_html', { html: `<div style="width:300px">${button}</div>` });
    await run('write_html', {
        html: `<div style="width:300px;display:flex;flex-direction:column">${button}</div>`,
    });
    assert.deepEqual(
        page.nodes.filter((layer) => layer.tag === 'button').map((layer) => layer.widthMode),
        ['hug', 'fill'],
    );
});

test('A flex column with another alignment does not stretch its layers', async () => {
    const { page, run } = fixture();

    for (const items of ['flex-start', 'center']) {
        await run('write_html', {
            html:
                `<div style="display:flex;flex-direction:column;align-items:${items};width:300px;padding:20px">` +
                '<h2>Short</h2><p>A long text that needs more than one line, so it takes the complete width</p>' +
                '<p style="white-space:nowrap">A long text that stays on one line, also when it does not fit here</p>' +
                '<button style="padding:8px">Save</button></div>',
        });
    }

    const inside = page.nodes.filter(
        (layer) => page.nodes.find((item) => item.id === layer.parent)?.w === 300,
    );
    assert.deepEqual(
        inside.map((layer) => layer.widthMode),
        ['hug', 'fill', 'hug', 'hug', 'hug', 'fill', 'hug', 'hug'],
    );

    // In a normal element, the text takes the width, also when its lines are in the center.
    await run('write_html', {
        html: '<div style="width:300px;text-align:center"><p>One</p></div>',
    });
    assert.equal(page.nodes.at(-1)!.widthMode, 'fill');
});

test('A drawn button, link and label are real elements in the code', async () => {
    const { page, doc: document, run } = fixture();
    await run('write_html', {
        html: '<div><button style="padding:8px">Save</button><a>Back</a><label>Name</label></div>',
    });
    const canvas = document.active;
    const { vue } = read(document, 'export_vue', { canvas, id: page.nodes[0].id });
    const { react } = read(document, 'export_react', { canvas, id: page.nodes[0].id });

    for (const code of [vue!, react!]) {
        assert.match(code, /<button type="button" class(?:Name)?="[^"]+">[^]*?<\/button>/);
        assert.match(code, /<a class(?:Name)?="[^"]+">[^]*?<\/a>/);
        assert.match(code, /<label class(?:Name)?="[^"]+">[^]*?<\/label>/);
        // The browser gives these elements a look of their own.
        assert.match(code, /appearance: none/);
        assert.match(code, /border: 0/);
        assert.match(code, /text-decoration: none/);
    }
});
test('Vue instance edits support primitive props, slot text, child layers and viewport changes', async () => {
    const { page, run, doc: document } = fixture();
    const layer = add(page, 'vue', 0, 0);
    const id = layer.id;
    layer.source = { path: 'Button.vue', values: {} };
    await run('set_instance_props', { id, values: { disabled: true } });
    assert.equal(layer.source?.values.disabled, true);
    await run('reset_instance_props', { id, keys: ['disabled'] });
    assert.deepEqual(layer.source?.values, {});
    await run('set_viewport', { id, width: 390 });
    assert.equal(layer.w, 390);
    await run('set_slot_text', { id, slot: 'default', text: 'Continue' });
    const icon = add(page, 'circle', 2, 2);
    await run('move_into_slot', { id: icon.id, owner: id, slot: 'default' });
    const result = read(document, 'get_slot_contents', { canvas: document.active, id });
    assert.equal(result.slots?.default, 'Continue');
    assert.equal(result.layers?.[0].id, icon.id);
    await assert.rejects(run('set_viewport', { id, all: true }));
});
