import assert from 'node:assert/strict';
import test from 'node:test';

import { inspectReact, neededProps } from '../src/frameworks/react/inspect.ts';

test('a React component needs its required properties, and no optional ones', () => {
    const typed = 'export default function Row({ items, note, children }) { return <i>{note}</i> }';
    assert.deepEqual(
        neededProps(inspectReact(typed)!, {
            items: { kind: 'array', required: true },
            note: { kind: 'string', required: false },
            children: { kind: 'unknown', required: true },
        }),
        [['items', 'array']],
    );
    // Plain JSX does not say what is optional, so only a default tells it.
    assert.deepEqual(
        neededProps(
            inspectReact(
                'export default function Row({ items, note = "x", more = [], children }) { return <i /> }',
            )!,
        ),
        [['items', 'unknown']],
    );
});
