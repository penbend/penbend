import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, empty } from '../src/core/model.ts';
import { readChildren } from '../src/editor/preview/session.ts';
import { targets } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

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
        views.map((child) => child.name),
        ['main', 'section', 'strong', 'span'],
    );
    assert.equal(views[3].parentId, views[2].id);
    assert.equal(sites[3].tree, undefined);
    const { selectionPath, resolveTarget } = await import('../src/core/layerSelection.ts');
    const page = empty();
    const frame = add(page, 'frame', 0, 0);
    const board = add(page, 'vue', 0, 0, frame.id);
    const other = add(page, 'rect', 0, 0, frame.id);
    const hit = { layer: board.id, child: views[3].id };
    const chain = selectionPath(page, hit, views);
    assert.deepEqual(
        chain.map((selectionTarget) => selectionTarget.child || selectionTarget.layer),
        [frame.id, board.id, ...views.map((child) => child.id)],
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
