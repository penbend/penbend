import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

import { parse } from '@vue/compiler-sfc';
import ts from 'typescript';

import { paintKeys, styleKeys } from '../src/core/elementStyle.ts';

const sourceRoot = resolve(import.meta.dirname, '../src');

function imports(file: string): string[] {
    const source = readFileSync(file, 'utf8');
    const scripts = file.endsWith('.vue')
        ? parse(source, { filename: file }).descriptor
        : undefined;
    const code = scripts
        ? [scripts.script?.content, scripts.scriptSetup?.content].join('\n')
        : source;

    return ts
        .preProcessFile(code)
        .importedFiles.map((entry) => entry.fileName)
        .filter((name) => name.startsWith('.'))
        .map((name) =>
            relative(sourceRoot, resolve(dirname(file), name))
                .split(sep)
                .join('/'),
        );
}

function checkImports(folder: string, blocked: (target: string, source: string) => boolean): void {
    const base = join(sourceRoot, folder);
    const violations: string[] = [];

    for (const name of readdirSync(base, { recursive: true, encoding: 'utf8' })) {
        if (! /\.(ts|vue|js)$/.test(name)) {
            continue;
        }

        const source = folder + '/' + name.split(sep).join('/');

        for (const target of imports(join(base, name))) {
            if (blocked(target, source)) {
                violations.push(source + ' imports ' + target);
            }
        }
    }

    assert.deepEqual(violations, []);
}

function inside(path: string, folder: string): boolean {
    return path === folder || path.startsWith(folder + '/');
}

test('all Vue views live under the editor', () => {
    const files = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' });
    const outside = files.filter(
        (name) => name.endsWith('.vue') && ! name.startsWith('editor' + sep),
    );

    assert.deepEqual(outside, []);
});

test('framework adapters use shared contracts instead of importing one another', () => {
    checkImports('frameworks/react', (target) => inside(target, 'frameworks/vue'));
    checkImports('frameworks/vue', (target) => inside(target, 'frameworks/react'));
});

test('documents and shared controls stay independent of host and editor state', () => {
    const forbidden = ['editor', 'server', 'mcp', 'cli', 'frameworks/vue', 'frameworks/react'];

    checkImports('core', (target) => forbidden.some((folder) => inside(target, folder)));
    checkImports('editor/controls', (target) => {
        return target !== 'core/color' && ! inside(target, 'editor/controls');
    });
});

test('the editor can run without loading the local host or server', () => {
    checkImports('editor', (target, source) => {
        if (inside(target, 'editor/local')) {
            return ! inside(source, 'editor/local');
        }

        return ['cli', 'mcp', 'server'].some((folder) => inside(target, folder));
    });
});

test('only the host knows an online service or the address of its own server', () => {
    const address = /['"`]\/api\/|api\.github\.com|githubusercontent\.com/;
    const files = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' });
    const violations = files.filter(
        (name) =>
            /\.(ts|vue|js)$/.test(name) &&
            address.test(readFileSync(join(sourceRoot, name), 'utf8')),
    );

    assert.deepEqual(violations, []);
});

test('every copyable paint property is measured by the preview', () => {
    const measured = new Set<string>(styleKeys);

    assert.deepEqual(
        paintKeys.filter((key) => ! measured.has(key)),
        [],
    );
    assert.equal(measured.size, styleKeys.length);
});
