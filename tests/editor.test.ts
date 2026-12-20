import assert from 'node:assert/strict';
import {
    cpSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { compileTemplate, parse } from '@vue/compiler-sfc';

import { apply, inspect, patch, previewSource } from '../engine/source.ts';

function fixture(t: import('node:test').TestContext) {
    const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'editor-test-'));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    const dir = join(tmp, 'example');
    cpSync('example', dir, { recursive: true });
    const read = (name: string) => readFileSync(join(dir, name), 'utf8');
    // The working example may already have edits applied through the editor.
    const snapshot = inspect(dir);
    apply(dir, 'Discover.vue', snapshot.versions['Discover.vue'], {
        'coast.title': 'Cinque Terre',
        'city.country': 'Japan',
    });
    apply(dir, 'PlaceCard.vue', snapshot.versions['PlaceCard.vue'], {
        'card.--image-radius': 'var(--card-radius)',
        'card.--label-size': '23px',
    });
    apply(dir, 'theme.css', snapshot.versions['theme.css'], { 'theme.--card-radius': '13px' });
    return { dir, read, base: inspect(dir) };
}

test('reads actual Vue instance props, CSS refs and token declarations', (t) => {
    const { base } = fixture(t);
    assert.equal(base.fields['coast.title'].value, 'Cinque Terre');
    assert.equal(base.fields['card.--image-radius'].value, 'var(--card-radius)');
    assert.equal(base.fields['theme.--card-radius'].value, '13px');
    assert.equal(Object.keys(base.fields).filter((k) => k.endsWith('.country')).length, 3);
});

test('patches just requested literals and compiles real Vue templates', (t) => {
    const { base, dir, read } = fixture(t);
    const file = 'Discover.vue',
        original = read(file);
    const edits = { 'coast.title': 'Porto & "Gaia"', 'city.country': 'Nippon' };
    const result = patch(dir, file, base.versions[file], edits);
    assert.equal(
        result,
        original.replace('Cinque Terre', 'Porto &amp; &quot;Gaia&quot;').replace('Japan', 'Nippon'),
    );
    assert.equal(read(file), original);
    for (const s of [original, result, previewSource(result), read('PlaceCard.vue')]) {
        const { descriptor, errors } = parse(s);
        assert.deepEqual(errors, []);
        assert.deepEqual(
            compileTemplate({ source: descriptor.template!.content, id: 'test', filename: file }).errors,
            [],
        );
    }
    apply(dir, file, base.versions[file], edits);
    assert.equal(read(file), result);
    assert.equal(inspect(dir).fields['coast.title'].value, edits['coast.title']);
    assert.equal(inspect(dir).versions['PlaceCard.vue'], base.versions['PlaceCard.vue']);
    assert.equal(inspect(dir).versions['theme.css'], base.versions['theme.css']);
});

test('applies independent component and theme changes, keeping token references', (t) => {
    const { dir, base, read } = fixture(t);
    const file = 'PlaceCard.vue',
        s = read(file);
    apply(dir, file, base.versions[file], { 'card.--label-size': '29px' });
    assert.equal(read(file), s.replace('23px', '29px'));
    apply(dir, 'theme.css', base.versions['theme.css'], { 'theme.--card-radius': '32px' });
    assert.match(read(file), /var\(--card-radius\)/);
    assert.match(read('theme.css'), /--card-radius: 32px;/);
});

test('rejects conflicts, nonliteral bindings and writes outside the example', (t) => {
    const { dir, base, read } = fixture(t);
    const file = 'Discover.vue',
        version = base.versions[file],
        edit = { 'coast.title': 'Change' };
    const external = read(file).replace('title="Cinque Terre"', ':title="cityName"');
    writeFileSync(join(dir, file), external);
    assert.throws(() => apply(dir, file, version, edit), /changed/);
    assert.throws(() => apply(dir, file, inspect(dir).versions[file], edit));
    assert.equal(read(file), external);
    assert.throws(() => apply(dir, '../Discover.vue', version, edit));
    assert.throws(() => apply(dir, 'theme.css', base.versions['theme.css'], edit));
    assert.throws(() =>
        apply(dir, 'theme.css', base.versions['theme.css'], { 'theme.--card-radius': 'url(x)' }),
    );
    rmSync(join(dir, file));
    symlinkSync(join(dir, 'theme.css'), join(dir, file));
    assert.throws(() => inspect(dir));
});

test('inspection and previews cannot follow a linked directory', (t) => {
    const { dir } = fixture(t);
    const alias = join(dir, '..', 'linked');
    symlinkSync(dir, alias);
    assert.throws(() => inspect(alias));
});
