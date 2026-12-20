import assert from 'node:assert/strict';
import { test } from 'node:test';

import { conflictRegion } from '../resources/ts/playground/recovery.ts';
test('the recovery view shows the saved and proposed changes against their common source', () => {
    const base = '<template>\r\n <h1>Board</h1>\r\n <p>Hi</p>\r\n</template>\r\n';
    const proposed = base.replace('Hi', 'New');
    const disk = base.replace('Board', 'Team');
    const result = conflictRegion(base, disk, proposed);
    assert.equal(result.line, 2);
    assert.equal(result.loaded, ' <h1>Board</h1>\n <p>Hi</p>');
    assert.equal(result.disk, ' <h1>Team</h1>\n <p>Hi</p>');
    assert.equal(result.proposed, ' <h1>Board</h1>\n <p>New</p>');
});
test('compares insertion, deletion and no target change without misaligning suffixes', () => {
    const result = conflictRegion('top\nold\nend', 'top\nend', 'top\nnew\nold\nend');
    assert.equal(result.disk, '');
    assert.equal(result.proposed, 'new\nold');
    assert.equal(result.loaded, 'old');
    assert.equal(result.line, 2);
    assert.equal(conflictRegion('a', 'a', 'a').disk, '');
    assert.equal(conflictRegion('a', 'a', 'a\nb').proposed, 'b');
});
