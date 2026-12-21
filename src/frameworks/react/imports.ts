import { basename, dirname, extname, relative } from 'node:path';

import { isReact } from '../adapter.ts';
import { inspectReact, reactComponent } from './inspect.ts';

import type { ComponentImports, ImportPlanner } from '../shared/componentImports.ts';

export const planReactImports: ImportPlanner = async (
    source,
    entry,
    steps,
    lookup,
    resolve,
    read,
) => {
    const paths = new Set(steps.flatMap((step) => ('path' in step ? [step.path] : [])));

    if (! paths.size) {
        return;
    }

    const module = inspectReact(source);

    if (! module || ! read) {
        throw new Error('Cannot read the component imports.');
    }

    const declarations: NonNullable<ComponentImports['declarations']> = new Map();
    const existing = new Map<string, Map<string, string>>();

    function describe(name: string, child: ReturnType<typeof reactComponent>): void {
        if (child) {
            declarations.set(name, {
                props: Object.fromEntries(child.fields.map((field) => [field.key, field.kind])),
                required: child.fields.filter((field) => field.required).map((field) => field.key),
            });
        }
    }

    for (const node of module.body) {
        if (node.type !== 'ImportDeclaration' || node.importKind === 'type') {
            continue;
        }

        const file = await resolve(node.source.value);

        if (! file || ! isReact(file)) {
            continue;
        }

        const names = existing.get(file) ?? new Map<string, string>();
        existing.set(file, names);

        for (const currentSpecifier of node.specifiers) {
            let key;

            if (currentSpecifier.type === 'ImportDefaultSpecifier') {
                key = 'default';
            } else if (
                currentSpecifier.type === 'ImportSpecifier' &&
                currentSpecifier.importKind !== 'type' &&
                currentSpecifier.imported.type === 'Identifier'
            ) {
                key = currentSpecifier.imported.name;
            } else {
                key = undefined;
            }

            if (! key || ! /^[A-Z]\w*$/.test(currentSpecifier.local.name)) {
                continue;
            }

            names.set(key, currentSpecifier.local.name);

            if (steps.some((step) => step.kind === 'swap')) {
                try {
                    describe(currentSpecifier.local.name, reactComponent(await read(file), key));
                } catch {
                    // External and excluded dependencies cannot be swapped.
                }
            }
        }
    }

    const names = new Map<string, string>();
    const generated = new Map<string, string>();

    for (const path of paths) {
        if (typeof path !== 'string' || ! isReact(path)) {
            throw new Error('Choose a React component.');
        }

        const file = await lookup(path);

        if (file === entry) {
            throw new Error('A component cannot include itself.');
        }

        const text = await read(file);
        const child =
            text === '' && steps.some((step) => step.kind === 'extract' && step.path === path)
                ? { name: 'default', fields: [], children: false }
                : reactComponent(text);

        if (! child) {
            throw new Error('Choose a default export or a single named component.');
        }

        const reuse = existing.get(file)?.get(child.name);

        if (reuse) {
            names.set(path, reuse);
            continue;
        }

        let stem =
            child.name === 'default'
                ? basename(file, extname(file)).replace(/\W/g, '')
                : child.name;

        if (! /^[A-Z]/.test(stem)) {
            stem = 'Project' + stem;
        }

        let name = stem;

        for (
            let index = 2;
            generated.has(name) || new RegExp('\\b' + name + '\\b').test(source);
            index++
        ) {
            name = stem + index;
        }

        let specifier = relative(dirname(entry), file)
            .replaceAll('\\', '/')
            .replace(/\.[jt]sx$/, '');

        if (! specifier.startsWith('./') && ! specifier.startsWith('../')) {
            specifier = './' + specifier;
        }

        if ((await resolve(specifier)) !== file) {
            throw new Error('The component import resolves to a different file.');
        }

        const binding =
            child.name === 'default'
                ? name
                : '{ ' + child.name + (child.name === name ? '' : ' as ' + name) + ' }';
        generated.set(name, 'import ' + binding + ' from ' + JSON.stringify(specifier) + ';');
        names.set(path, name);
        describe(name, child);
    }

    // Insert after the directive prologue (e.g. 'use client'). Only remove our own lines.
    const offset = module.body[0].start!;
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    let inserted = '';

    function sync(code: string, ids: { name: string }[]): string {
        if (! code.startsWith(inserted, offset)) {
            throw new Error('Cannot safely update generated imports.');
        }

        const rest = code.slice(offset + inserted.length);
        const used = new Set(ids.map((specifier) => specifier.name));
        inserted = [...generated]
            .filter(([name]) => used.has(name))
            .map(([, line]) => line + newline)
            .join('');

        return code.slice(0, offset) + inserted + rest;
    }

    return { names, declarations, sync };
};
