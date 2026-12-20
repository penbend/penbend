import assert from 'node:assert/strict';
import test from 'node:test';

import { capabilities } from '../src/frameworks/adapter.ts';
import { reactPreview } from '../src/frameworks/react/preview.ts';
import { vuePreview } from '../src/frameworks/vue/preview.ts';

test('component capabilities reflect the available preview and editing adapters', () => {
    assert.equal(capabilities('Field.vue'), vuePreview.capabilities);
    assert.equal(vuePreview.capabilities.sourceEdits, true);
    for (const path of ['Field.tsx', 'Field.jsx']) {
        assert.equal(capabilities(path), reactPreview.capabilities);
        assert.equal(capabilities(path)?.sourceEdits, false);
        assert.equal(capabilities(path)?.slots, false);
        assert.equal(capabilities(path)?.impact, false);
    }
    assert.equal(capabilities('data.ts'), undefined);
});
