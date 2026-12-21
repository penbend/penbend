import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const eslint = new ESLint();

async function violations(filePath, source) {
    const [result] = await eslint.lintText(source, { filePath });
    assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message);
    return result.messages.map(({ ruleId }) => ruleId);
}

for (const directory of ['editor/local', 'editor/controls']) {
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
        'src/editor/local/Example.vue',
        '<template><p v-if="ready">Ready</p><p v-else>Loading</p></template>',
    );
    assert.ok(ids.includes('vue/no-bare-strings-in-template'));
    assert.ok(ids.includes('vue/no-restricted-syntax'));
});

test('Native date formatting belongs in the shared formatter', async () => {
    const source = "export const format = new Intl.DateTimeFormat('en');\n";
    const rule = 'no-restricted-syntax';
    const page = await violations('src/editor/local/example.ts', source);
    const formatter = await violations('src/editor/controls/useFormat.ts', source);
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

test('Editor features use public controls and keep partials local', async () => {
    const file = 'src/editor/sidebar/example.ts';
    const rule = 'no-restricted-imports';
    const shared = await violations(file, "import { Button } from '../controls';");
    const direct = await violations(file, "import Button from '../controls/Button.vue';");
    const local = await violations(file, "import Header from './_Header.vue';");
    const internal = await violations(file, "import Header from '../inspector/_Header.vue';");

    assert.ok(!shared.includes(rule));
    assert.ok(direct.includes(rule));
    assert.ok(!local.includes(rule));
    assert.ok(internal.includes(rule));
});
