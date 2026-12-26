import assert from 'node:assert/strict';
import test from 'node:test';

import { keepPicture, releasePicture } from '../src/editor/sidebar/pagePictures.ts';

test('the last pictures of pages stay, and the oldest one goes first', () => {
    const gone: number[] = [];
    const drops = Array.from({ length: 62 }, (_, index) => () => void gone.push(index));
    drops.slice(0, 60).forEach(keepPicture);
    assert.deepEqual(gone, []);
    // This card came back on the screen and left again, so it is not the oldest one.
    releasePicture(drops[0]);
    keepPicture(drops[0]);
    keepPicture(drops[60]);
    assert.deepEqual(gone, [1]);
    // A card on the screen does not count.
    releasePicture(drops[2]);
    keepPicture(drops[61]);
    assert.deepEqual(gone, [1]);
});
