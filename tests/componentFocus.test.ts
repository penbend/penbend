import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, commit, copy, empty, history, travel } from '../src/core/model.ts';
import {
    type ComponentFocus,
    definitionsFor,
    focusPage,
    mergeFocus,
} from '../src/editor/interactions/componentFocus.ts';
import { drawnComponents } from '../src/frameworks/vue/structure.ts';

test('editing one shared definition updates all uses in one history step, keeping overrides and project boundaries', () => {
    const currentHistory = history();
    const page = currentHistory.current;
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    add(frame, 'text', 8, 8, root.id).text = 'Default';
    const path = 'src/components/Banner.vue';

    for (const [name, vite] of [
        ['Home', 'project'],
        ['About', 'project'],
        ['Other', 'another'],
    ]) {
        const layer = add(page, 'vue', 100, 80);
        layer.source = {
            path: 'atlas/src/pages/' + name + '.vue',
            vite,
            values: {},
            nested: { n0: { text: name } },
            structure: {
                version: 'v',
                steps: [
                    { kind: 'component', path, placement: 'inside', id: 's', frame: copy(frame) },
                ],
            },
        };
    }

    const focus: ComponentFocus = {
        owner: page.nodes[0].id,
        site: 'n0',
        project: 'project',
        path,
        name: 'Banner',
        x: 142,
        y: 121,
        w: 420,
        h: 210,
    };
    const working = copy(focusPage(page, focus)!);
    assert.equal(working.nodes[0].x, 142);
    working.nodes[1].text = 'Updated';
    working.viteTokens = { project: { '--color-brand': '#abcdfe' } };
    const next = mergeFocus(page, focus, working);
    assert.deepEqual(next.viteTokens, working.viteTokens);
    assert.equal(definitionsFor(next)[0].frame.viteTokens, undefined);
    const saved = {
        ...focus,
        saved: { path: 'atlas/' + path, vite: 'project', values: {} },
        version: 'v',
    };
    const savedPage = copy(focusPage(next, saved)!);
    savedPage.viteTokens!.project['--color-brand'] = '#224488';
    assert.deepEqual(mergeFocus(next, saved, savedPage).viteTokens, savedPage.viteTokens);
    commit(currentHistory, next);
    assert.equal(definitionsFor(next).length, 2);

    function texts(): string[] {
        return currentHistory.current.nodes.map(
            (currentLayer) =>
                drawnComponents(currentLayer.source?.structure)[0].frame.nodes[1].text,
        );
    }

    assert.deepEqual(texts(), ['Updated', 'Updated', 'Default']);
    assert.equal(currentHistory.current.nodes[1].source!.nested!.n0.text, 'About');
    assert.equal(drawnComponents(next.nodes[0].source?.structure)[0].frame.nodes[0].x, 0);
    travel(currentHistory, -1);
    assert.deepEqual(texts(), ['Default', 'Default', 'Default']);
});
test('frame sizing, alignment and mobile overrides round trip into scoped CSS', async () => {
    const { exportVue, styleFor } = await import('../src/frameworks/vue/export.ts');
    const page = empty();
    const frame = add(page, 'frame', 0, 0);
    const title = add(page, 'text', 8, 8, frame.id);
    Object.assign(frame, {
        layout: 'row',
        justify: 'center',
        items: 'flex-end',
        widthMode: 'fill',
        heightMode: 'hug',
        responsive: { mobile: { layout: 'column', padding: 8, gap: 12 } },
    });
    Object.assign(title, { widthMode: 'fill', heightMode: 'hug' });
    const styles = styleFor(page, frame);
    assert.equal(styles['align-items'], 'flex-end');
    assert.equal(styles['justify-content'], 'center');
    assert.equal(styleFor(page, title).flex, '1 1 0%');
    const code = exportVue(page, frame.id);
    assert.match(code, /@media \(max-width: 639px\)/);
    assert.match(code, /flex-direction: column/);
    assert.match(code, /gap: 12px/);
    assert.match(code, /height: max-content/);
});
