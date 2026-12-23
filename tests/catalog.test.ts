import assert from 'node:assert/strict';
import test from 'node:test';

import { canIndex, catalogFile, resolveColor } from '../src/frameworks/shared/scan.ts';

test('folder scan omits dependencies, build output, hidden files, env and unrelated files', () => {
    for (const path of [
        'vendor/a.vue',
        'app/.env',
        'app/.secret/Foo.vue',
        'app/node_modules/ui/Data.vue',
        'app/dist/styles.css',
        'app/main.php',
        'storage/framework/cache/foo.css',
        'app/../app.vue',
        'app/test.spec.ts',
        'public/build/s.css',
    ]) {
        assert.equal(canIndex(path), false, path);
    }

    assert.equal(canIndex('app/resources/ts/Pages/Profile/Page.vue'), true);
    assert.equal(canIndex('app/resources/theme.css'), true);
});
test('reads nested Vue components and scoped CSS without executing source', () => {
    const file = catalogFile(
        'app/pages/Albums/Page.vue',
        `<script setup>throw Error('must never run')</script>
 <template><div><ArtistCard :name="name"><template #footer><my-tag/></template></ArtistCard><ArtistCard/></div></template>
 <style scoped>.label{--font-gap: 12px}</style>`,
    );
    assert.equal(file.type, 'page');
    assert.deepEqual(file.uses, ['ArtistCard', 'my-tag']);
    assert.equal(file.tokens[0].name, '--font-gap');
    assert.equal(
        catalogFile('app/pages/Albums/Components/ArtistCard.vue', '<template><b/></template>').type,
        'component',
    );
    assert.equal(catalogFile('src/App.vue', '<template><b/></template>').type, 'page');
    assert.equal(catalogFile('src/shell/App.vue', '<template><b/></template>').type, 'component');
});
test('reads theme aliases and rejects ambiguous or cyclic color links', () => {
    const { tokens } = catalogFile(
        'ui.css',
        '@theme {--primary:var(--blue); --blue:#01020b;--a:var(--b);--b:var(--a);--c:#fff;--c:#000;}',
    );
    assert.equal(resolveColor(tokens[0], tokens), '#01020b');
    assert.equal(resolveColor(tokens[2], tokens), undefined);
    assert.equal(resolveColor({ ...tokens[0], value: 'var(--c)' }, tokens), undefined);
    assert.equal(resolveColor({ ...tokens[0], value: 'url(//example.com)' }, tokens), undefined);
});
test('preview helpers are available without adding them to the Vue and CSS catalog', async () => {
    const { canPreview } = await import('../src/frameworks/shared/scan.ts');

    for (const path of ['project/src/prices.ts', 'project/src/dates.js']) {
        assert.equal(canPreview(path), true);
        assert.equal(canIndex(path), false);
    }

    for (const path of [
        'project/.hidden.js',
        'project/vendor/a.ts',
        'node_modules/vue.js',
        'project/a.php',
    ]) {
        assert.equal(canPreview(path), false);
    }
});
