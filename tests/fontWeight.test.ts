import assert from 'node:assert/strict';
import test from 'node:test';

import { weightRank } from '../src/core/typography.ts';

function chosen(weight: number, files: string[]): string {
    return files.toSorted((first, second) => {
        return weightRank(first, weight) - weightRank(second, weight);
    })[0];
}

// https://www.w3.org/TR/css-fonts-4/#font-style-matching
test('a text takes the same font file as in a browser', () => {
    assert.equal(chosen(600, ['100 900', '700']), '100 900');
    assert.equal(chosen(500, ['400', '700']), '400');
    assert.equal(chosen(400, ['300', '500', '700']), '500');
    assert.equal(chosen(450, ['300', '600']), '300');
    assert.equal(chosen(400, ['600', '700']), '600');
    assert.equal(chosen(600, ['500', '800']), '800');
    assert.equal(chosen(900, ['400', '700']), '700');
    assert.equal(chosen(300, ['100', '400']), '100');
    assert.equal(chosen(200, ['300', '400']), '300');
    assert.equal(chosen(700, ['normal', 'bold']), 'bold');
});
