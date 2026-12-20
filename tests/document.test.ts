import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { reconnectProject } from '../src/core/document.ts';
import { add, createDocument } from '../src/core/index.ts';
import { exampleAliases } from '../src/server/connections.ts';

test('older Atlas designs keep previews, definitions and token edits when the example moves', () => {
    const doc = createDocument();
    const page = doc.canvases[0].page;
    const aliases = exampleAliases('/workspace/editor');
    const old = createHash('sha256').update('/workspace/penbend/samples/atlas').digest('hex').slice(0, 24);
    const layer = add(page, 'vue', 0, 0);
    layer.source = { vite: old, path: 'atlas/src/pages/Board.vue', values: {} };
    page.definitions = [structuredClone(layer)];
    page.viteTokens = { [old]: { ink: 'red' }, atlas: { paper: 'blue' }, unrelated: { ink: 'green' } };
    reconnectProject(doc, aliases, 'atlas');
    assert.equal(layer.source.vite, 'atlas');
    assert.equal(page.definitions[0].source?.vite, 'atlas');
    assert.deepEqual(page.viteTokens, { atlas: { ink: 'red', paper: 'blue' }, unrelated: { ink: 'green' } });
    assert.equal(createDocument().canvases[0].page.nodes.length, 0);
});
