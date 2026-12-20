import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const eslint = new ESLint();

async function violations(filePath, source) {
    const [result] = await eslint.lintText(source, { filePath });
    assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message);
    return result.messages.map(({ ruleId }) => ruleId);
}

for (const directory of ['workspace', 'design-system/components']) {
    test('Icon-only buttons need an accessible name in ' + directory, async () => {
        const ids = await violations(
            'resources/ts/' + directory + '/Example.vue',
            '<template><Button icon-only><Icon :icon="copy" /></Button></template>',
        );
        assert.ok(ids.includes('ui/icon-only-button-has-a-name'));
    });
}

test('Page templates require translated copy and explicit conditions', async () => {
    const ids = await violations(
        'resources/ts/workspace/Example.vue',
        '<template><p v-if="ready">Ready</p><p v-else>Loading</p></template>',
    );
    assert.ok(ids.includes('vue/no-bare-strings-in-template'));
    assert.ok(ids.includes('vue/no-restricted-syntax'));
});

test('Native date formatting belongs in the shared formatter', async () => {
    const source = "export const format = new Intl.DateTimeFormat('en');\n";
    const rule = 'no-restricted-syntax';
    const page = await violations('resources/ts/workspace/example.ts', source);
    const formatter = await violations('resources/ts/design-system/lib/useFormat.ts', source);
    assert.ok(page.includes(rule));
    assert.ok(!formatter.includes(rule));
});
