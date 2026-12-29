import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reportAddress } from '../src/editor/local/report.ts';

test('a report has the versions and the errors, and no folder of the person', () => {
    const address = new URL(
        reportAddress({
            version: '1.2.3',
            system: 'macOS',
            projects: [{ name: 'shop', root: '/Users/ada/Code/shop', stack: 'Vue · Tailwind CSS' }],
            errors: [
                'Cannot find /Users/ada/Code/shop/src/Card.vue',
                'Cannot read C:\\Users\\ada\\notes and /home/ada/tool.js',
                'Cannot find /Users/ada/Code/shop/src/Card.vue',
            ],
        }),
    );
    assert.equal(
        address.origin + address.pathname,
        'https://github.com/penbend/penbend/issues/new',
    );
    const { template, version, system, project, error } = Object.fromEntries(address.searchParams);
    assert.deepEqual([template, version, system], ['bug.yml', '1.2.3', 'macOS']);
    assert.equal(project, 'Vue · Tailwind CSS');
    assert.equal(error, 'Cannot find src/Card.vue\nCannot read ~\\notes and ~/tool.js');
    assert.doesNotMatch(address.href, /ada|shop/);
});

test('a report without an error stays short, and a long one still fits in an address', () => {
    const known = { version: '1.2.3', system: 'Linux', projects: [] };
    const short = new URL(reportAddress({ ...known, errors: [] }));
    assert.equal(short.searchParams.has('error'), false);
    assert.equal(short.searchParams.has('project'), false);
    const errors = Array.from({ length: 40 }, (_, index) => index + ' ' + 'x'.repeat(200));
    assert.ok(reportAddress({ ...known, errors }).length < 4000);
});
