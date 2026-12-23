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
test('Static HTML imports native layers and excludes executable markup and remote URLs', async () => {
    const { page, run } = fixture();
    const result = await run('write_html', {
        html: '<section style="display:flex;gap:12px"><span style="color:#124056">Studio</span></section>',
    });
    assert.equal(page.nodes[0].layout, 'row');
    assert.equal(page.nodes[1].parent, result.id);
    assert.equal(page.nodes[1].text, 'Studio');
    assert.equal(page.nodes[1].fill, '#124056');

    for (const html of [
        '<script>x()</script>',
        '<div onclick="x()"></div>',
        '<p>{{prop}}</p>',
        '<div style="background:url(https://example.com)"></div>',
    ]) {
        await assert.rejects(run('write_html', { html }));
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
