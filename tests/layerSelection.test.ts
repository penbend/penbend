import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, empty } from '../resources/ts/playground/model.ts';
import { instrumentEntry } from '../resources/ts/preview/instrument.ts';
import { targets } from '../resources/ts/preview/nested.ts';
import { readChildren } from '../resources/ts/preview/session.ts';

test('selection ancestry includes conditional and non-movable Vue layers without making them reorderable', async () => {
    const { entry } = instrumentEntry(
        '<template><main><section><strong><span v-if="visible">Title</span></strong></section></main></template>',
    );
    const sites = targets(entry);
    const views = readChildren(
        entry,
        sites.map(({ id }) => ({ id, x: 0, y: 0, w: 40, h: 20 })),
    );
    assert.deepEqual(
        views.map((v) => v.name),
        ['main', 'section', 'strong', 'span'],
    );
    assert.equal(views[3].parentId, views[2].id);
    assert.equal(sites[3].tree, undefined);
    const { selectionPath, resolveTarget } = await import('../resources/ts/playground/layerSelection.ts');
    const d = empty();
    const frame = add(d, 'frame', 0, 0);
    const board = add(d, 'vue', 0, 0, frame.id);
    const other = add(d, 'rect', 0, 0, frame.id);
    const hit = { layer: board.id, child: views[3].id };
    const chain = selectionPath(d, hit, views);
    assert.deepEqual(
        chain.map((s) => s.child || s.layer),
        [frame.id, board.id, ...views.map((v) => v.id)],
    );
    assert.deepEqual(resolveTarget(chain, [], 'shallow'), chain[0]);
    assert.deepEqual(resolveTarget(chain, chain.slice(0, 2), 'shallow'), chain[1]);
    assert.deepEqual(resolveTarget(chain, chain.slice(0, 2), 'deeper'), chain[2]);
    assert.deepEqual(resolveTarget(chain, chain.slice(0, 2), 'deep'), hit);
    assert.deepEqual(
        resolveTarget(chain, [chain[0], { layer: other.id, child: '' }], 'shallow'),
        chain[1],
    );
    assert.deepEqual(resolveTarget(chain.slice(0, 3), chain, 'shallow'), chain[2]);
});
