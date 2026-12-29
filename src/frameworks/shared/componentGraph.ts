import { parse } from '@vue/compiler-sfc';

import { exportedBinding } from '../vue/componentSources.ts';
import { bindings, statements } from './bindings.ts';
import { packagesOf } from './filters.ts';

import type { Statement } from '@babel/types';

interface Files {
    // The folder of the project.
    root: string;
    read: (file: string) => string | Promise<string>;
    resolve: (specifier: string, importer: string) => Promise<string | undefined>;
}

function declares(body: Statement[], name: string): boolean {
    return body.some((statement) => {
        if (statement.type === 'ExportDefaultDeclaration') {
            return name === 'default';
        }

        if (statement.type !== 'ExportNamedDeclaration' || statement.source) {
            return false;
        }

        const { declaration, specifiers } = statement;
        const names = specifiers.map((item) =>
            item.exported.type === 'Identifier' ? item.exported.name : item.exported.value,
        );

        if (declaration?.type === 'VariableDeclaration') {
            names.push(
                ...declaration.declarations.flatMap(({ id }) =>
                    id.type === 'Identifier' ? id.name : [],
                ),
            );
        } else if (declaration && 'id' in declaration && declaration.id?.type === 'Identifier') {
            names.push(declaration.id.name);
        }

        return names.includes(name);
    });
}

// A file and the name of its export.
export interface Origin {
    file: string;
    name: string;
}

// The components that a component file shows. An index file lists components that have nothing to do
// with each other, so follow each name in it to the file of that component.
export function componentGraph({ root, read: readFile, resolve }: Files): {
    // The file that declares an imported component. An index file can only pass it on.
    find: (specifier: string, name: string, importer: string) => Promise<Origin | undefined>;
    // The components that a file imports, by the names in that file.
    imports: (file: string) => Promise<Map<string, Origin>>;
    uses: (file: string) => Promise<Set<string>>;
    reaches: (starts: Iterable<string>, target: string) => Promise<boolean>;
} {
    const packages = packagesOf(root);

    // A plugin can add a file that is not on disk.
    async function read(file: string): Promise<string> {
        try {
            return await readFile(file);
        } catch {
            return '';
        }
    }

    async function locate(specifier: string, importer: string): Promise<string | undefined> {
        const file = (await resolve(specifier, importer))?.split('?')[0];

        return file && /\.(?:vue|[cm]?[jt]sx?)$/.test(file) && ! packages.test(file)
            ? file
            : undefined;
    }

    async function origin(
        file: string,
        name: string,
        visited: Set<string>,
    ): Promise<Origin | undefined> {
        if (file.endsWith('.vue')) {
            return name === 'default' ? { file, name } : undefined;
        }

        if (visited.has(file + ' ' + name)) {
            return;
        }

        visited.add(file + ' ' + name);
        const body = statements(await read(file));
        const binding = exportedBinding(body, name);

        if (binding) {
            const next = await locate(binding.source, file);

            return next ? origin(next, binding.name, visited) : undefined;
        }

        if (declares(body, name)) {
            return { file, name };
        }

        for (const statement of body) {
            if (statement.type !== 'ExportAllDeclaration') {
                continue;
            }

            const next = await locate(statement.source.value, file);
            const found = next && (await origin(next, name, visited));

            if (found) {
                return found;
            }
        }
    }

    async function find(
        specifier: string,
        name: string,
        importer: string,
    ): Promise<Origin | undefined> {
        const file = await locate(specifier, importer);

        return file ? origin(file, name, new Set()) : undefined;
    }

    async function partsOf(file: string): Promise<{ markup: string; script: string }> {
        const source = await read(file);

        if (! file.endsWith('.vue')) {
            return { markup: source, script: source };
        }

        const { template, script, scriptSetup } = parse(source).descriptor;

        return {
            markup: template?.content ?? '',
            script: [script?.content, scriptSetup?.content].join('\n'),
        };
    }

    async function follow(
        script: string,
        file: string,
        names?: Set<string>,
    ): Promise<Map<string, Origin>> {
        const found = new Map<string, Origin>();

        for (const [name, binding] of bindings(statements(script))) {
            if (! /^[A-Z]/.test(name) || (names && ! names.has(name))) {
                continue;
            }

            const target = await find(binding.source, binding.name, file);

            if (target) {
                found.set(name, target);
            }
        }

        return found;
    }

    async function imports(file: string): Promise<Map<string, Origin>> {
        return follow((await partsOf(file)).script, file);
    }

    async function uses(file: string): Promise<Set<string>> {
        const { markup, script } = await partsOf(file);
        const tags = new Set(
            Array.from(markup.matchAll(/<([A-Za-z][\w-]*)/g), ([, tag]) =>
                tag.replace(/(?:^|-)(\w)/g, (_, letter: string) => letter.toUpperCase()),
            ),
        );
        const found = await follow(script, file, tags);

        return new Set(Array.from(found.values(), (target) => target.file));
    }

    async function reaches(starts: Iterable<string>, target: string): Promise<boolean> {
        const pending = [...starts];
        const seen = new Set<string>();

        while (pending.length) {
            const file = pending.pop()!;

            if (file === target) {
                return true;
            }

            if (! seen.has(file)) {
                seen.add(file);
                pending.push(...(await uses(file)));
            }
        }

        return false;
    }

    return { find, imports, uses, reaches };
}
