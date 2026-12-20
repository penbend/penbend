import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { reconnectProject } from '../src/core/document.ts';
import { add, createDocument } from '../src/core/index.ts';
import { focusPage, mergeFocus } from '../src/editor/interactions/componentFocus.ts';
import { exampleAliases } from '../src/server/connections.ts';

test('older Atlas designs keep previews, definitions and token edits when the example moves', () => {
    const document = createDocument();
    const page = document.canvases[0].page;
    const aliases = exampleAliases('/workspace/editor');
    const old = createHash('sha256')
        .update('/workspace/penbend/samples/atlas')
        .digest('hex')
        .slice(0, 24);
    const layer = add(page, 'vue', 0, 0);
    layer.source = { vite: old, path: 'atlas/src/pages/Board.vue', values: {} };
    const path = 'src/components/SessionCard.vue';
    const saved = { vite: 'atlas', path: 'atlas/' + path, values: {} };
    const focus = {
        owner: layer.id,
        name: 'SessionCard',
        project: 'atlas',
        path,
        site: '',
        saved,
        x: 0,
        y: 0,
        w: 360,
        h: 240,
    };
    const draft = structuredClone(layer);
    draft.id = 'definition-' + old + '-' + path;
    draft.source = { ...saved, vite: old, nested: { root: { title: 'Edited' } } };
    page.definitions = [draft];
    page.viteTokens = {
        [old]: { ink: 'red' },
        atlas: { paper: 'blue' },
        unrelated: { ink: 'green' },
    };
    reconnectProject(document, aliases, 'atlas');
    assert.equal(layer.source.vite, 'atlas');
    assert.equal(page.definitions[0].source?.vite, 'atlas');
    const working = focusPage(page, focus)!;
    assert.equal(working.nodes[0].source?.nested?.root.title, 'Edited');
    delete working.nodes[0].source!.nested;
    assert.deepEqual(mergeFocus(page, focus, working).definitions, []);
    assert.deepEqual(page.viteTokens, {
        atlas: { ink: 'red', paper: 'blue' },
        unrelated: { ink: 'green' },
    });
    assert.equal(createDocument().canvases[0].page.nodes.length, 0);
});
