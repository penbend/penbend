import assert from 'node:assert/strict';
import test from 'node:test';

import { promoteReactDefaults } from '../src/frameworks/react/transform.ts';
import { readPropSchema } from '../src/frameworks/shared/propSchema.ts';
import { promoteDefaults } from '../src/frameworks/vue/props.ts';

const types = `export type Mode = 'short' | 'long'
interface Link { label: string; url?: string }
export interface Inputs { title: string; mode?: Mode; count?: 1 | 2; links: Link[]; options: { enabled: boolean }; unknown: External }`;

async function load(path: string): Promise<{ source: string; file: string } | undefined> {
    if (path === '@/props') {
        return { source: 'export type { Inputs as Settings } from \'./types\'', file: 'barrel.ts' };
    }

    if (path === './types') {
        return { source: types, file: 'types.ts' };
    }
}

const imports = 'import type { Settings as Props } from \'@/props\';';
const vue =
    '<script setup lang="ts">' +
    imports +
    'const { mode=\'short\', title }=defineProps<Props>()</script><template><p>{{title}}</p></template>';
const react =
    imports +
    'import {memo,forwardRef} from \'react\';export const Other=1;export default memo(forwardRef<HTMLDivElement, Props>(({mode=\'short\',title},ref)=><div ref={ref}>{title}</div>))';

for (const [file, source] of [
    ['Message.vue', vue],
    ['Message.tsx', react],
]) {
    test(file + ' resolves aliases, re-exports, nested fields and supported defaults', async () => {
        const schema = await readPropSchema(source, file, load);
        assert.equal(schema.title.required, true);
        assert.equal(schema.count.kind, 'number');
        assert.deepEqual(schema.count.options, ['1', '2']);
        assert.equal(schema.mode.required, false);
        assert.equal(schema.mode.initial, 'short');
        assert.deepEqual(schema.mode.options, ['short', 'long']);
        assert.equal(schema.options.members?.enabled.kind, 'boolean');
        assert.equal(schema.links.item?.members?.url.required, false);
        assert.equal(schema.unknown.kind, 'unknown');
        const result = file.endsWith('.vue')
            ? promoteDefaults(source, { mode: 'long' }, schema)
            : promoteReactDefaults(source, { mode: 'long' }, schema);
        assert.throws(() =>
            file.endsWith('.vue')
                ? promoteDefaults(source, { mode: 'invalid' }, schema)
                : promoteReactDefaults(source, { mode: 'invalid' }, schema),
        );
        assert.equal(result, source.replace('\'short\'', '"long"'));
    });
}

test('only explicit Vue runtime literals are promoted', () => {
    const source =
        '<script setup>defineProps({count:{type:Number,default:3},name:{type:String,default:()=>getName()}})</script><template><p/></template>';
    assert.equal(promoteDefaults(source, { count: 5 }), source.replace('default:3', 'default:5'));
    assert.throws(() => promoteDefaults(source, { name: 'Other' }));
});
