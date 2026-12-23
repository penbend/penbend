import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ref } from 'vue';

import { useReviewFrames } from '../src/editor/review/useReviewFrames.ts';

test('a review waits for each preview, and a failed preview does not stop it', () => {
    const paths = ref<string[]>();
    const frames = useReviewFrames(() => paths.value);
    assert.equal(frames.allReady.value, false);

    paths.value = ['src/Card.vue', 'src/Page.vue'];
    frames.reset();
    assert.equal(frames.waiting.value, 'Card.vue, Page.vue');
    frames.report(0, true, '');
    assert.equal(frames.waiting.value, 'Page.vue');
    assert.equal(frames.allReady.value, false);

    frames.report(1, true, 'No server');
    assert.equal(frames.allReady.value, true);
    assert.equal(frames.failed.value, 'Page.vue');

    frames.reset();
    assert.equal(frames.allReady.value, false);
    assert.equal(frames.failed.value, '');
});
