import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import postcss from 'postcss';

import { cssColor } from '../src/core/color.ts';
import { declaredTokens } from '../src/frameworks/shared/importedCss.ts';
import { previewTheme } from '../src/frameworks/shared/previewTheme.ts';
import { patchTheme, readTheme } from '../src/frameworks/shared/theme.ts';
import {
    applyTheme,
    buildPreview,
    type CompiledPreview,
    viteProject,
} from '../src/frameworks/shared/vite.ts';

test('only unique direct global hex literals can be applied and only the value changes', () => {
    const source = [
        '/* #abc */',
        ':root { --ink :  #AbC  /* brand */; --link:var(--ink); --gray:#999; --space: 8px; }',
        '.dark { --gray:#aaa; --local:#bbb; }',
        '@media screen { :root { --small:#abc; } }',
        '@theme static { --color-main:#112233; --color-muted:#abcd; }',
        '@theme inline { --color-muted-alt:var(--ink); }',
        '@layer base { :root { --base: #DEF } }',
    ].join('\r\n');
    const tokens = readTheme(source);
    assert.deepEqual(Object.keys(tokens), ['--ink', '--color-main', '--base']);
    assert.equal(tokens['--ink'].line, 2);
    assert.equal(tokens['--ink'].value, '#AbC');
    const edits = { '--ink': '#1100ee', '--color-main': '#ff00aa' };
    assert.equal(
        patchTheme(source, edits),
        source.replace('#AbC', '#1100ee').replace('#112233', '#ff00aa'),
    );

    for (const key of [
        '--gray',
        '--link',
        '--local',
        '--small',
        '--color-muted',
        '--space',
        '--no',
        'constructor',
    ]) {
        assert.throws(() => patchTheme(source, { [key]: '#eeeeee' }));
    }

    for (const value of [
        '#fff; color:red',
        '#abcdef\n',
        '#fff',
        '#12345678',
        'var(--ink)',
        '#aabbcc',
    ]) {
        assert.throws(() => patchTheme(source, { '--ink': value }));
    }

    assert.throws(() => patchTheme(source, {}));
});

test('applies selected Tailwind tokens once, rebuilding both page and component before writing', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-theme-'));
    context.after(() => rm(root, { force: true, recursive: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const file = join(root, project.css!);
    const original = (await readFile(file, 'utf8')).replace(
        /--color-lagoon: #[\da-f]+/i,
        '--color-lagoon: #174e4d',
    );
    await writeFile(file, original);
    const paths = ['src/components/Board.vue', 'src/components/SessionCard.vue'];
    const first = await buildPreview(project, paths[0]);
    const second = await buildPreview(project, paths[1]);
    const entries = [first, second].map((currentPath, index) => ({
        path: paths[index],
        version: currentPath.version!,
    }));
    const { version, path, tokens } = first.theme!;
    assert.equal(path, 'src/style.css');
    assert.equal(tokens['--color-lagoon'].value, '#174e4d');
    const edits = { '--color-lagoon': '#443377' };

    function apply(allowed = true): Promise<CompiledPreview[]> {
        return applyTheme(project, path, version, edits, entries, () => allowed);
    }

    await assert.rejects(apply(false), /read.only/i);
    await assert.rejects(
        applyTheme(project, 'other.css', version, edits, entries, () => true),
        /stylesheet/i,
    );
    await assert.rejects(applyTheme(project, path, version, edits, [], () => true));
    await assert.rejects(
        applyTheme(
            project,
            path,
            version,
            edits,
            [entries[0], { ...entries[1], version: '0'.repeat(64) }],
            () => true,
        ),
        /changed/,
    );
    assert.equal(await readFile(file, 'utf8'), original);
    const previews = await apply();
    assert.equal(previews.length, 2);

    for (const [currentIndex, preview] of previews.entries()) {
        assert.equal(preview.version, entries[currentIndex].version);
        assert.notEqual(preview.theme!.version, version);
        assert.equal(preview.colors['--color-lagoon'], '#443377');
        assert.equal(preview.theme!.tokens['--color-lagoon'].value, '#443377');
    }

    const expected = original.replace('#174e4d', '#443377');
    assert.equal(await readFile(file, 'utf8'), expected);
    await assert.rejects(apply(), /changed/);
    assert.equal(await readFile(file, 'utf8'), expected);
});

test('plain CSS updates a base color without replacing aliases or touching conditional definitions', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-css-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        'import vue from \'@vitejs/plugin-vue\'; export default {plugins:[vue()]}',
    );
    await writeFile(join(root, 'Card.vue'), '<template><h1>Hello</h1></template>');
    const source =
        ':root { --ink : #ABC; --text:var(--ink); --surface:#fff }\n.dark { --surface:#333 }';
    const file = join(root, 'tokens.css');
    await writeFile(file, source);
    const project = await viteProject(root, 'tokens.css');
    const preview = await buildPreview(project, 'Card.vue');
    const theme = preview.theme!;
    assert.deepEqual(Object.keys(theme.tokens), ['--ink']);
    const entries = [{ path: 'Card.vue', version: preview.version! }];
    await assert.rejects(
        applyTheme(
            project,
            theme.path,
            theme.version,
            { '--text': '#222222' },
            entries,
            () => true,
        ),
        /Unsupported/,
    );
    const [fresh] = await applyTheme(
        project,
        theme.path,
        theme.version,
        { '--ink': '#11cc77' },
        entries,
        () => true,
    );
    assert.equal(fresh.colors['--text'], '#11cc77');
    assert.equal(await readFile(file, 'utf8'), source.replace('#ABC', '#11cc77'));
});

test('color review shows exact declarations and requires consistent writable previews', async () => {
    const { projectTheme, reviewColors } = await import('../src/core/theme.ts');
    const theme = {
        path: 'colors.css',
        version: 'a',
        tokens: readTheme(':root { --brand : #ABC /* keep */; --other:#123; }'),
    };
    const preview = {
        theme,
        version: 'vue',
        writable: true,
        document: '',
        isPage: false,
        source: { path: 'Card.vue', values: {} },
    };
    assert.deepEqual(projectTheme([preview]).theme, theme);
    assert.match(projectTheme([{ ...preview, writable: false }]).reason, /Read-only/);
    assert.match(
        projectTheme([preview, { ...preview, theme: { ...theme, version: 'b' } }]).reason,
        /Refresh/,
    );
    const [brand, other, alias] = reviewColors(theme, {
        '--brand': '#001144',
        '--other': '#112233',
        '--alias': '#aabbcc',
    });
    assert.equal(brand.before, '--brand : #ABC /* keep */;');
    assert.equal(brand.after, '--brand : #001144 /* keep */;');
    assert.equal(brand.reason, '');
    assert.equal(other.reason, 'Unchanged');
    assert.equal(alias.reason, 'Export only');
});

test('a color token is known in each form that a project writes', () => {
    const css = `@layer theme {
        :root, :host {
            --color-gray-300: oklch(0.872 0.01 258.338);
            --color-border: var(--color-gray-300);
            --ink: 222 47% 11%;
            --color-ink: hsl(var(--ink));
            --color-soft: #d1d5dc80;
            --color-line: var(--missing, #aabbcc);
            --color-one: var(--color-two);
            --color-two: var(--color-one);
            --radius-tile: 12px;
        }
    }
    @supports (color: color-mix(in lab, red, red)) {
        :root { --color-soft: color-mix(in oklab, var(--color-gray-300) 25%, transparent) }
    }
    @media (prefers-color-scheme: dark) {
        :root { --color-border: #000000 }
    }`;
    const { colors, palette } = previewTheme(
        postcss.parse(css),
        new Map(),
        declaredTokens(css.replace(/--color-gray-300: .*/, '')),
        'app.css',
        css,
    );
    assert.deepEqual(colors, {
        '--color-border': '#d1d5dc',
        '--color-ink': '#0f1729',
        '--color-soft': '#d1d5dc40',
        '--color-line': '#aabbcc',
    });
    // Tailwind adds this one.
    assert.deepEqual(palette, { '--color-gray-300': '#d1d5dc' });
});

test('a mix of two colors is the one that the browser shows', () => {
    // The values come from Chromium.
    assert.equal(cssColor('color-mix(in srgb, #ff0000 25%, #0000ff)'), '#4000bf');
    assert.equal(cssColor('color-mix(in oklab, #ff0000, #0000ff)'), '#8c53a2');
    assert.equal(cssColor('color-mix(in oklch, #ff0000, #0000ff)'), '#ba00c2');
    assert.equal(cssColor('color-mix(in oklch, #cc3344 40%, #3355aa)'), '#8244a7');
    assert.equal(cssColor('color-mix(in oklab, #112233 30%, transparent)'), '#1122334d');
    assert.equal(cssColor('color-mix(in srgb, #ff0000 20%, #0000ff 30%)'), '#66009980');
    assert.equal(cssColor('hsl(222 47% 11% / 50%)'), '#0f172980');
    assert.equal(cssColor('url(//example.com)'), undefined);
});

test('a token from an imported file is known, also when no component uses it', async (context) => {
    const root = join(await mkdtemp(join(tmpdir(), 'penbend-tokens-')), 'atlas');
    context.after(() => rm(join(root, '..'), { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const style = join(root, 'src/style.css');
    await writeFile(style, '@import \'./tokens.css\';\n' + (await readFile(style, 'utf8')));
    await writeFile(
        join(root, 'src/tokens.css'),
        '@theme { --color-harbor: oklch(0.872 0.01 258.338); --color-quay: var(--color-harbor); --radius-tile: 9px }',
    );
    const preview = await buildPreview(await viteProject(root), 'src/components/SessionCard.vue');
    const { colors, theme, css } = preview;
    assert.equal(colors['--color-quay'], '#d1d5dc');
    assert.equal(theme!.design!['--radius-tile'].value, '9px');
    assert.ok(css.includes('.bg-quay'), 'a person can choose it as a class');
});
