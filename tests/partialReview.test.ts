import assert from 'node:assert/strict';
import test from 'node:test';

import { rebaseOperations, splitOperations } from '../src/editor/review/operations.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { targets } from '../src/frameworks/shared/nested.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

for (const react of [false, true]) {
    test(
        (react ? 'React' : 'Vue') + ' reviews only the insertion and replays the pending move',
        () => {
            const body = '<main><p>First</p><p>Second</p></main>';
            const code = react
                ? 'export default function Message(){return ' + body + '}'
                : '<template>' + body + '</template>';
            const instrument = react ? instrumentReact : instrumentEntry;
            const [root, , second] = targets(instrument(code).entry);
            const plan = splitOperations(
                [
                    { kind: 'up', id: second.id },
                    { kind: 'insert', id: root.id, tag: 'span', text: 'Hi' },
                    { kind: 'wrap', id: 'n1' },
                ],
                [1],
            );
            const subset = restructure(
                code,
                plan.selected,
                undefined,
                undefined,
                undefined,
                react,
            ).entry;
            assert.match(subset.source, /First.*Second.*Hi/s);
            const written = instrument(subset.source).entry;
            const full = restructure(
                code,
                [
                    { kind: 'up', id: second.id },
                    { kind: 'insert', id: root.id, tag: 'span', text: 'Hi' },
                    { kind: 'wrap', id: 'n1' },
                ],
                undefined,
                undefined,
                undefined,
                react,
            ).entry;
            const remaining = rebaseOperations(plan, subset, written, full);
            const draft = restructure(
                written.source,
                remaining.steps,
                undefined,
                undefined,
                undefined,
                react,
            ).entry;
            assert.match(draft.source, /Second.*First.*<div.*Hi/s);
            assert.equal(remaining.ids.get('n2'), 'n1');
            assert.equal(remaining.ids.get('n1'), targets(written).at(-1)?.id);
        },
    );
}

test('operations cannot depend on an unchecked wrapper', () => {
    assert.throws(
        () =>
            splitOperations(
                [
                    { kind: 'wrap', id: 'a' },
                    { kind: 'nest', id: 'b', parent: 'n0' },
                ],
                [1],
            ),
        /operation 1/,
    );
});
