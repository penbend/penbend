import { basename, dirname, extname, join, relative } from 'node:path';

import { pictureFile } from '../../core/images.ts';
import { isReact } from '../adapter.ts';
import { unusedName } from '../shared/componentImports.ts';
import { reactPictures } from '../shared/pictures.ts';
import { componentKey } from '../shared/structure.ts';
import { inspectReact, reactComponent } from './inspect.ts';

import type { ComponentImports, ImportPlanner } from '../shared/componentImports.ts';

export const planReactImports: ImportPlanner = async (
    source,
    entry,
    steps,
    lookup,
    resolve,
    read,
    addresses = new Map(),
    listed = new Map(),
) => {
    const chosen = new Map(
        steps.flatMap((step) => ('path' in step ? [[componentKey(step), step] as const] : [])),
    );

    if (! chosen.size && ! addresses.size) {
        return;
    }

    const module = inspectReact(source);

    if (! module || ! read) {
        throw new Error('Cannot read the component imports.');
    }

    const declarations: NonNullable<ComponentImports['declarations']> = new Map();
    const existing = new Map<string, Map<string, string>>();
    const pictures = new Map<string, string>();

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
        const picture = pictureFile.test(node.source.value) && node.specifiers[0];

        if (file && picture && picture.type === 'ImportDefaultSpecifier') {
            pictures.set(file, picture.local.name);
        }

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

    for (const [key, step] of chosen) {
        const { path } = step;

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
                : reactComponent(text, 'exportName' in step ? step.exportName : undefined);

        if (! child) {
            throw new Error('Choose a component that this file exports.');
        }

        const known = [...listed].find(([, origin]) => {
            return origin.file === file && origin.name === child.name;
        });
        const reuse = existing.get(file)?.get(child.name) ?? known?.[0];

        if (reuse) {
            names.set(key, reuse);
            continue;
        }

        let stem =
            child.name === 'default'
                ? basename(file, extname(file)).replace(/\W/g, '')
                : child.name;

        if (! /^[A-Z]/.test(stem)) {
            stem = 'Project' + stem;
        }

        const name = unusedName(stem, source, generated.keys());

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
        names.set(key, name);
        describe(name, child);
    }

    const { images, imports } = reactPictures(addresses, source, generated.keys(), (address) =>
        pictures.get(join(dirname(entry), address)),
    );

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
        inserted = [...generated, ...imports]
            .filter(([name]) =>
                imports.has(name) ? rest.includes('src={' + name + '}') : used.has(name),
            )
            .map(([, line]) => line + newline)
            .join('');

        return code.slice(0, offset) + inserted + rest;
    }

    return { names, images, declarations, sync };
};
