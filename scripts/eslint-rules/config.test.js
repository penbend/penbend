import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const eslint = new ESLint();

async function violations(filePath, source) {
    const [result] = await eslint.lintText(source, { filePath });
    assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message);
    return result.messages.map(({ ruleId }) => ruleId);
}

for (const directory of ['app', 'ui/components']) {
    test('Icon-only buttons need an accessible name in ' + directory, async () => {
        const ids = await violations(
            'src/' + directory + '/Example.vue',
            '<template><Button icon-only><Icon :icon="copy" /></Button></template>',
        );
        assert.ok(ids.includes('ui/icon-only-button-has-a-name'));
    });
}

test('Page templates require translated copy and explicit conditions', async () => {
    const ids = await violations(
        'src/app/Example.vue',
        '<template><p v-if="ready">Ready</p><p v-else>Loading</p></template>',
    );
    assert.ok(ids.includes('vue/no-bare-strings-in-template'));
    assert.ok(ids.includes('vue/no-restricted-syntax'));
});

test('Native date formatting belongs in the shared formatter', async () => {
    const source = "export const format = new Intl.DateTimeFormat('en');\n";
    const rule = 'no-restricted-syntax';
    const page = await violations('src/app/example.ts', source);
    const formatter = await violations('src/ui/composables/useFormat.ts', source);
    assert.ok(page.includes(rule));
    assert.ok(!formatter.includes(rule));
});

test('TypeScript readability rules catch compressed control flow and ambiguous types', async () => {
    const ids = await violations('src/core/example.ts', [
        'type Item = { visible: boolean };',
        'const read = (item: Item) => {',
        '    const visible = item.visible, fallback = false;',
        '    if (!visible) return fallback;',
        '    return visible ? 1 : fallback ? 2 : 3;',
        '};',
    ].join('\n'));

    for (const rule of [
        'curly',
        'func-style',
        'no-nested-ternary',
        'one-var',
        'space-unary-ops',
        'penbend/separate-declarations',
        '@typescript-eslint/consistent-type-definitions',
        '@typescript-eslint/explicit-function-return-type',
    ]) {
        assert.ok(ids.includes(rule), rule);
    }
});

test('Vue scripts use the same spacing and allow inline callbacks', async () => {
    const ids = await violations('src/editor/Example.vue', [
        '<script setup lang="ts">',
        'interface Item { visible: boolean }',
        'function visible(items: Item[]): Item[] {',
        '    return items.filter((item) => item.visible);',
        '}',
        '</script>',
        '<template><div /></template>',
    ].join('\n'));

    assert.ok(ids.includes('penbend/separate-declarations'));
    assert.ok(!ids.includes('func-style'));
    assert.ok(!ids.includes('@typescript-eslint/explicit-function-return-type'));
});
