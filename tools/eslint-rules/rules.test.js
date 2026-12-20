import { after as afterAll, describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import vueParser from 'vue-eslint-parser';

import ui from './index.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = (...args) => it.only(...args);
RuleTester.afterAll = afterAll;

const tester = new RuleTester({
  languageOptions: {
    parser: vueParser,
    ecmaVersion: 2022,
    sourceType: 'module',
  },
});

const vue = (template, script = '') => ({
  filename: 'Component.vue',
  code: `<script setup>\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`,
});

const errors = (messageId, count = 1) => Array.from({ length: count }, () => ({ messageId }));

tester.run('no-text-xs', ui.rules['no-text-xs'], {
  valid: [
    vue('<p class="text-sm text-dim-ink">Hi</p>'),
    vue('<p :class="[\'text-sm\', { \'font-mono\': mono }]">Hi</p>'),
    { filename: 'styles.ts', code: 'export const label = \'text-sm text-xsmall-ish\';' },
  ],
  invalid: [
    { ...vue('<p class="font-sans text-xs">Hi</p>'), errors: errors('textXs') },
    { ...vue('<p class="md:text-xs/5">Hi</p>'), errors: errors('textXs') },
    { ...vue('<p :class="{ \'text-xs\': small }">Hi</p>'), errors: errors('textXs') },
    { ...vue('<p :class="`${tone} text-xs`">Hi</p>'), errors: errors('textXs') },
    { filename: 'styles.ts', code: 'export const label = \'hover:!text-xs\';', errors: errors('textXs') },
  ],
});

const EM_DASH = String.fromCharCode(0x2014);

tester.run('no-em-dash', ui.rules['no-em-dash'], {
  valid: [
    { filename: 'a.ts', code: 'const range = \'1-3\'; // one to three' },
    vue('<p>Hosted in the EU, always.</p>'),
  ],
  invalid: [
    { filename: 'a.ts', code: `// one ${EM_DASH} two`, errors: errors('emDash') },
    { filename: 'a.ts', code: `const empty = '${EM_DASH}', other = '${EM_DASH}';`, errors: errors('emDash', 2) },
    { ...vue(`<p>Hosted ${EM_DASH} always</p>`), errors: errors('emDash') },
  ],
});

tester.run('lucide-icons-only', ui.rules['lucide-icons-only'], {
  valid: [
    { filename: 'a.ts', code: 'import { CheckIcon } from \'@lucide/vue\';' },
    { filename: 'a.ts', code: 'import Icons from \'./icons/index.js\';' },
    { filename: 'a.ts', code: 'import { Button } from \'@penbend/design-system/button\';' },
  ],
  invalid: [
    { filename: 'a.ts', code: 'import { Check } from \'lucide-vue-next\';', errors: errors('lucideOnly') },
    { filename: 'a.ts', code: 'import { CheckIcon } from \'@heroicons/vue/24/solid\';', errors: errors('lucideOnly') },
    { filename: 'a.ts', code: 'import { PhCheck } from \'@phosphor-icons/vue\';', errors: errors('lucideOnly') },
    { filename: 'a.ts', code: 'import Check from \'~icons/mdi/check\';', errors: errors('lucideOnly') },
    { filename: 'a.ts', code: 'import { Icon } from \'@iconify/vue\';', errors: errors('lucideOnly') },
  ],
});

const NO_NAME = { message: 'An icon-only Button needs an aria-label: its name for a screen reader.' };

tester.run('icon-only-button-has-a-name', ui.rules['icon-only-button-has-a-name'], {
  valid: [
    vue('<Button :aria-label="t(\'Copy\')" icon-only><Icon /></Button>'),
    vue('<Button aria-label="Copy" icon-only><Icon /></Button>'),
    vue('<Button aria-label="Copy" :icon-only="true"><Icon /></Button>'),
    vue('<Button color="tertiary" size="sm">Copy</Button>'),
  ],
  invalid: [
    { ...vue('<Button icon-only><Icon /></Button>'), errors: [{ ...NO_NAME, line: 6, column: 1, endLine: 6, endColumn: 19 }] },
    { ...vue('<Button iconOnly><Icon /></Button>'), errors: [NO_NAME] },
    { ...vue('<Button :icon-only="true"><Icon /></Button>'), errors: [NO_NAME] },
    { ...vue('<Button :iconOnly="true"><Icon /></Button>'), errors: [NO_NAME] },
    { ...vue('<div><Button icon-only><Icon /></Button><Button title="Copy" icon-only><Icon /></Button></div>'), errors: [NO_NAME, NO_NAME] },
  ],
});

tester.run('use-design-system', ui.rules['use-design-system'], {
  valid: [
    vue('<Button>Save</Button><ToolButton /><InputControl /><Dialog />'),
    vue('<input type="file" webkitdirectory hidden>'),
    vue('<div :style="{ color: layer.color }" class="bg-surface" />'),
    vue('<a href="#abc">Link</a>'),
  ],
  invalid: [
    { ...vue('<button>Save</button><input><select /><textarea /><dialog />'), errors: errors('control', 5) },
    { ...vue('<span class="bg-[#bababa]" style="color: #fff" />'), errors: errors('color', 2) },
    { ...vue('<div :style="{ color: \'#ababab\' }" />'), errors: errors('color') },
    { ...vue('<div />'), filename: 'Button.vue', options: [['Button']], errors: errors('duplicate') },
  ],
});
