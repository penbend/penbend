import { basename, dirname, relative } from 'node:path';

import { parse } from '@vue/compiler-sfc';

import { unusedName } from '../shared/componentImports.ts';
import { vuePictures } from '../shared/pictures.ts';
import { instrumentEntry } from './instrument.ts';
import { declaredProps } from './props.ts';

import type { Origin } from '../shared/componentGraph.ts';
import type { ComponentImports } from '../shared/componentImports.ts';
import type { Step } from '../shared/structure.ts';

export type { ComponentImports } from '../shared/componentImports.ts';

// Only the project resolver supplies file paths. Clients never supply import text or identifiers.
export async function planImports(
    source: string,
    entry: string,
    steps: Step[],
    lookup: (path: string) => Promise<string>,
    resolve: (specifier: string) => Promise<string | undefined>,
    readComponent?: (file: string) => Promise<string> | string,
    addresses: ReadonlyMap<string, string> = new Map(),
    listed: ReadonlyMap<string, Origin> = new Map(),
): Promise<ComponentImports | undefined> {
    const paths = new Set(
        steps.flatMap((step) =>
            step.kind === 'extract' || step.kind === 'component' || step.kind === 'swap'
                ? [step.path]
                : [],
        ),
    );

    const images = vuePictures(addresses);

    if (! paths.size) {
        return images.size ? { names: new Map(), images, sync: (code) => code } : undefined;
    }

    const { scriptSetup, script } = parse(source).descriptor;

    if ((! scriptSetup && script) || scriptSetup?.src) {
        throw new Error('Use a Vue file with an inline script setup or just a template.');
    }

    const declarations: NonNullable<ComponentImports['declarations']> = new Map();
    const swaps = steps.some((step) => step.kind === 'swap');

    async function describe(file: string, name: string): Promise<void> {
        if (! swaps || ! readComponent || declarations.has(name)) {
            return;
        }

        const required: string[] = [];
        const props = declaredProps(await readComponent(file), required, file);
        declarations.set(name, { props, required });
    }

    const existing = new Map(Array.from(listed, ([name, { file }]) => [file, name]));

    for (const [name, specifier] of instrumentEntry(source).imports) {
        if (! /^[A-Z][A-Za-z0-9_]*$/.test(name)) {
            continue;
        }

        const file = await resolve(specifier);

        if (file) {
            existing.set(file, name);

            try {
                await describe(file, name);
            } catch {
                /* Unresolved prop declarations cannot be swapped. */
            }
        }
    }

    const names = new Map<string, string>();
    const generated = new Map<string, string>();
    const newline = source.includes('\r\n') ? '\r\n' : '\n';

    for (const path of paths) {
        if (typeof path !== 'string' || ! path.endsWith('.vue') || /[<>\r\n]/.test(path)) {
            throw new Error('Invalid Vue component path.');
        }

        const file = await lookup(path);

        if (file === entry) {
            throw new Error('A component cannot include itself.');
        }

        const reuse = existing.get(file);

        if (reuse) {
            names.set(path, reuse);
            continue;
        }

        let stem = basename(file, '.vue')
            .split(/[^A-Za-z0-9]+/)
            .filter(Boolean)
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join('');

        if (
            ! /^[A-Z]/.test(stem) ||
            [
                'Component',
                'Slot',
                'Template',
                'Transition',
                'TransitionGroup',
                'Teleport',
                'Suspense',
                'KeepAlive',
            ].includes(stem)
        ) {
            stem = 'Project' + stem;
        }

        const name = unusedName(stem, source, generated.keys());

        let specifier = relative(dirname(entry), file).replaceAll('\\', '/');

        if (! specifier.startsWith('.')) {
            specifier = './' + specifier;
        }

        if ((await resolve(specifier)) !== file) {
            throw new Error('The component import resolves to a different file.');
        }

        generated.set(name, 'import ' + name + ' from ' + JSON.stringify(specifier));
        names.set(path, name);
        await describe(file, name);
    }

    // Rebuild only the lines we added. Deleting the last new instance restores
    // the original setup block byte for byte, including template-only files.
    let inserted = '';

    function sync(code: string, ids: { name: string }[]): string {
        if (! generated.size) {
            return code;
        }

        if (inserted) {
            const offset = scriptSetup ? parse(code).descriptor.scriptSetup?.loc.start.offset : 0;

            if (offset === undefined || ! code.startsWith(inserted, offset)) {
                throw new Error('Cannot safely update generated imports.');
            }

            code = code.slice(0, offset) + code.slice(offset + inserted.length);
        }

        const used = new Set(ids.map((specifier) => specifier.name));
        const lines = Array.from(generated)
            .filter(([name]) => used.has(name))
            .map(([, line]) => line)
            .join(newline);
        inserted = '';

        if (! lines) {
            return code;
        }

        if (! scriptSetup) {
            inserted = '<script setup>' + newline + lines + newline + '</script>' + newline;

            return inserted + code;
        }

        const at = parse(code).descriptor.scriptSetup!.loc.start.offset;
        inserted = newline + lines + (code[at] === '\r' || code[at] === '\n' ? '' : newline);

        return code.slice(0, at) + inserted + code.slice(at);
    }

    return { names, images, sync, declarations };
}
