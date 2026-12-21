import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, commit, copy, empty, history, travel } from '../src/core/model.ts';
import {
    type ComponentFocus,
    definitionsFor,
    editable,
    focusPage,
    mergeFocus,
} from '../src/editor/componentFocus.ts';
import { drawnComponents } from '../src/frameworks/shared/structure.ts';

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
    const source = page.nodes[0].source!;
    assert.equal(editable(source, path), true);
    assert.equal(editable(source, undefined), false);
    assert.equal(editable({ ...source, vite: undefined }, path), false);
    assert.equal(editable(source, 'src/Other.vue', focus), false);
    assert.equal(editable(source, path, { ...focus, saved: source }), false);
    assert.equal(editable(source, 'src/Other.vue', { ...focus, saved: source }), true);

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
    const { styleFor } = await import('../src/frameworks/shared/export.ts');
    const { exportVue } = await import('../src/frameworks/vue/export.ts');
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

test('returning to a parent component retains nested drafts without applying its own draft twice', () => {
    const page = empty();
    const owner = add(page, 'vue', 0, 0);
    const parent: ComponentFocus = {
        owner: owner.id,
        site: 'p',
        project: 'project',
        path: 'Panel.vue',
        saved: { path: 'app/Panel.vue', vite: 'project', values: {} },
        name: 'Panel',
        x: 10,
        y: 10,
        w: 200,
        h: 300,
    };
    const child: ComponentFocus = {
        ...parent,
        parent,
        site: 'c',
        path: 'Header.vue',
        saved: { path: 'app/Header.vue', vite: 'project', values: {} },
        name: 'Header',
    };
    const panel = copy(focusPage(page, parent)!);
    panel.nodes[0].source!.nested = { p: { color: 'red' } };
    const edited = mergeFocus(page, parent, panel);
    const header = copy(focusPage(edited, child)!);
    header.nodes[0].source!.nested = { c: { color: 'blue' } };
    const updated = mergeFocus(edited, child, header);
    const back = focusPage(updated, parent)!;
    assert.deepEqual(back.nodes[0].source, panel.nodes[0].source);
    assert.deepEqual(
        back.definitions?.map((item) => item.source),
        [header.nodes[0].source],
    );
    assert.equal(updated.definitions?.length, 2);
    assert.equal(page.definitions?.length ?? 0, 0);
});

test('item labels survive leaving focus without becoming template changes', () => {
    const page = empty();
    const owner = add(page, 'vue', 0, 0);
    const focus: ComponentFocus = {
        owner: owner.id,
        site: 'nav',
        project: 'project',
        path: 'Menu.vue',
        saved: { path: 'app/Menu.vue', vite: 'project', values: {} },
        name: 'Menu',
        x: 0,
        y: 0,
        w: 250,
        h: 600,
    };
    const working = copy(focusPage(page, focus)!);
    const labels = { 'loop0_version~sRecent': 'History' };
    working.nodes[0].source!.itemLabels = labels;
    const updated = mergeFocus(page, focus, working);
    const reopened = focusPage(updated, focus)!.nodes[0].source!;
    assert.deepEqual(reopened.itemLabels, labels);
    assert.equal(reopened.nested, undefined);
});
