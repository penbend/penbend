import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    type ComponentFocus,
    definitionsFor,
    focusPage,
    mergeFocus,
} from '../resources/ts/playground/componentFocus.ts';
import { add, commit, copy, empty, history, travel } from '../resources/ts/playground/model.ts';
import { drawnComponents } from '../resources/ts/preview/structure.ts';

test('editing one shared definition updates all uses in one history step, keeping overrides and project boundaries', () => {
    const h = history();
    const page = h.current;
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    add(frame, 'text', 8, 8, root.id).text = 'Default';
    const path = 'src/components/Banner.vue';
    for (const [name, vite] of [
        ['Home', 'project'],
        ['About', 'project'],
        ['Other', 'another'],
    ]) {
        const n = add(page, 'vue', 100, 80);
        n.source = {
            path: 'atlas/src/pages/' + name + '.vue',
            vite,
            values: {},
            nested: { n0: { text: name } },
            structure: {
                version: 'v',
                steps: [{ kind: 'component', path, placement: 'inside', id: 's', frame: copy(frame) }],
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
    commit(h, next);
    assert.equal(definitionsFor(next).length, 2);
    const texts = () =>
        h.current.nodes.map((n) => drawnComponents(n.source?.structure)[0].frame.nodes[1].text);
    assert.deepEqual(texts(), ['Updated', 'Updated', 'Default']);
    assert.equal(h.current.nodes[1].source!.nested!.n0.text, 'About');
    assert.equal(drawnComponents(next.nodes[0].source?.structure)[0].frame.nodes[0].x, 0);
    travel(h, - 1);
    assert.deepEqual(texts(), ['Default', 'Default', 'Default']);
});
test('frame sizing, alignment and mobile overrides round trip into scoped CSS', async () => {
    const { exportVue, styleFor } = await import('../resources/ts/playground/export.ts');
    const d = empty();
    const frame = add(d, 'frame', 0, 0);
    const title = add(d, 'text', 8, 8, frame.id);
    Object.assign(frame, {
        layout: 'row',
        justify: 'center',
        items: 'flex-end',
        widthMode: 'fill',
        heightMode: 'hug',
        responsive: { mobile: { layout: 'column', padding: 8, gap: 12 } },
    });
    Object.assign(title, { widthMode: 'fill', heightMode: 'hug' });
    const styles = styleFor(d, frame);
    assert.equal(styles['align-items'], 'flex-end');
    assert.equal(styles['justify-content'], 'center');
    assert.equal(styleFor(d, title).flex, '1 1 0%');
    const code = exportVue(d, frame.id);
    assert.match(code, /@media \(max-width: 639px\)/);
    assert.match(code, /flex-direction: column/);
    assert.match(code, /gap: 12px/);
    assert.match(code, /height: max-content/);
});
