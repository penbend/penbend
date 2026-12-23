import { readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintPluginVue from 'eslint-plugin-vue';
import ts from 'typescript-eslint';
import * as pluginImport from 'eslint-plugin-import-x';

import betterTailwindcss from 'eslint-plugin-better-tailwindcss';
import globals from 'globals';

import { readability } from './scripts/typescript-style.mjs';
import ui from './scripts/eslint-rules/index.js';

const sharedComponents = readdirSync(new URL('./src/editor/controls/', import.meta.url))
  .filter(name => name.endsWith('.vue'))
  .map(name => name.slice(0, -4));

// The example projects are editable fixtures with their own UI conventions.
const examples = ['examples/**'];

export default defineConfig(
  {
    ignores: [
      'dist/**', 'output/**', 'node_modules/**', 'vendor/**', 'public/build/**', 'storage/**', 'bootstrap/cache/**',
      '.phpstan/**', '.superpowers/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: examples,
    extends: [eslintPluginVue.configs['flat/essential']],
    languageOptions: { parserOptions: { parser: ts.parser }, globals: globals.browser },
    rules: { 'vue/multi-word-component-names': 'off' },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,vue}'],
    ignores: examples,
    extends: [
      eslintPluginVue.configs['flat/recommended'],
      {
        plugins: {
          'import': pluginImport,
        },
        files: [
          '*.vue',
          '*.ts',
          '**/*.vue',
          '**/*.ts',
        ],
        languageOptions: {
          parserOptions: {
            parser: ts.parser,
          },
          globals: {
            ...globals.browser,
            ...globals.es2022,
          },
        },
        rules: {
          'no-undef': 'off',

          '@typescript-eslint/no-unused-vars': [
            'error',
            {
              'argsIgnorePattern': '^_',
            }
          ],
          'semi': ['error', 'always'],
          'comma-dangle': ['error', 'always-multiline'],
          'vue/multi-word-component-names': 'off',

          'vue/require-default-prop': 'off',

          'vue/no-undef-components': 'error',

          'vue/no-v-text-v-html-on-component': 'off',
          'vue/no-v-html': 'off',
          'import/no-mutable-exports': 'error',
          'import/no-named-default': 'error',
          'import/no-self-import': 'error',
          'import/no-webpack-loader-syntax': 'error',
          'quotes': ['error', 'single'],
          'sort-imports': ['error', {
            ignoreCase: true,
            ignoreDeclarationSort: true,                     // don't sort lines here
            ignoreMemberSort: false,                         // do sort named members
            memberSyntaxSortOrder: ['none', 'all', 'multiple', 'single'],
            allowSeparatedGroups: false,
          }],
          'import/order': ['error', {
            groups: [
              'builtin',     // node builtins
              'external',    // npm deps
              'internal',    // aliased paths (e.g., @/…)
              ['parent', 'sibling', 'index'],
              'object',
              'type',
            ],
            pathGroups: [
              { pattern: '@/**', group: 'internal', position: 'before' },
              { pattern: '@penbend/**', group: 'external' },
            ],
            pathGroupsExcludedImportTypes: ['builtin'],
            'newlines-between': 'always',
            alphabetize: { order: 'asc', caseInsensitive: true },
          }],
        },
      },
      readability,
      {
        files: ['**/*.{js,mjs,cjs,ts,vue}'],
        plugins: { ui },
        rules: {
          'ui/no-em-dash': 'error',
        },
      },
      {
        files: ['**/*.{ts,vue}'],
        rules: {
          'ui/no-text-xs': 'error',
          'ui/lucide-icons-only': 'error',
        },
      },
      {
        files: ['**/*.test.ts'],
        rules: {
          'vue/one-component-per-file': 'off',
        },
      },
      {
        files: ['**/*.vue'],
        rules: {
          'ui/icon-only-button-has-a-name': 'error',
          'vue/no-restricted-syntax': ['error', {
            selector: 'VAttribute[directive=true][key.name.name=/^else(-if)?$/]',
            message: 'No v-else or v-else-if: give each branch its own v-if with the inverse condition. At a template root that makes a fragment, so add inheritAttrs: false and v-bind="$attrs" on every branch.',
          }],
        },
      },
      {
        files: ['src/editor/**/*.{vue,ts}'],
        rules: {
          'no-restricted-imports': ['error', {
            patterns: [
              { group: ['**/controls/*'], message: 'Import shared controls from the controls entry point.' },
              { group: ['../**/_*.vue'], message: 'Keep private partials beside their parent.' },
            ],
          }],
        },
      },
      {
        files: ['src/**/*.vue'],
        ignores: ['src/editor/controls/**'],
        rules: { 'ui/use-design-system': ['error', sharedComponents] },
      },
      {
        files: ['src/editor/controls/**/*.vue'],
        rules: {
          'vue/attributes-order': ['error', {
            order: [
              'DEFINITION',
              'LIST_RENDERING',
              'CONDITIONALS',
              'RENDER_MODIFIERS',
              'GLOBAL',
              'UNIQUE',
              'SLOT',
              'TWO_WAY_BINDING',
              'OTHER_DIRECTIVES',
              'ATTR_DYNAMIC',
              'ATTR_STATIC',
              'ATTR_SHORTHAND_BOOL',
              'EVENTS',
              'CONTENT',
            ],
            alphabetical: true,
          }],
        },
      },
      {
        files: ['src/editor/controls/**/*.{ts,vue}'],
        plugins: { 'better-tailwindcss': betterTailwindcss },
        settings: {
          'better-tailwindcss': {
            cwd: fileURLToPath(new URL('./', import.meta.url)),
            entryPoint: 'src/editor/local/app.css',
          },
        },
        rules: {
          'better-tailwindcss/enforce-consistent-class-order': 'error',
        },
      },
      {
        files: ['src/frameworks/vue/boot.js', 'src/frameworks/react/boot.js', 'src/frameworks/shared/boot.js', 'src/frameworks/shared/browser.js', 'src/frameworks/shared/runProject.js'],
        languageOptions: { globals: { ...globals.browser, Vue: "readonly" } },
      },
      {
        files: ['tests/browser/**/*.cjs'],
        languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
        rules: { '@typescript-eslint/no-require-imports': 'off' },
      },
      {
        files: ['src/**/*.vue'],
        rules: {
          'vue/no-bare-strings-in-template': ['error', {
            allowlist: ['(', ')', ',', '.', '&', '+', '-', '=', '*', '/', '#', '%', '!', '?', ':', '[', ']', '{', '}', '<', '>', '|', '…', '×', '@', '0', '↑', '↓', '↵', 'Penbend'],
            attributes: { '/.+/': ['title', 'aria-label', 'aria-placeholder', 'aria-roledescription', 'aria-valuetext', 'placeholder', 'label', 'help', 'description', 'note', 'action', 'empty', 'link'] },
          }],
        },
      },
      {
        files: ['**/*.{ts,vue}'],
        ignores: [
          'src/editor/controls/useFormat.ts',
          '**/*.test.ts',
          '**/tests/**',
        ],
        rules: {
          'no-restricted-syntax': ['error',
            { selector: "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']", message: 'Use useFormat() from the design system.' },
            { selector: "NewExpression[callee.object.name='Intl'][callee.property.name='NumberFormat']", message: 'Use useFormat() from the design system.' },
            { selector: "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]", message: 'Use useFormat() from the design system.' },
          ],
        },
      },
    ],
  },
);
