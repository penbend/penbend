import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { parse } from '@babel/parser';

import type { Statement } from '@babel/types';

export interface Binding {
    name: string;
    source: string;
}

export interface Startup {
    dependencies: Set<string>;
    statements: Statement[];
    imports: Map<string, Binding>;
}

// Read metadata without importing the production entry, router or application root.
export async function readStartupFile(root: string, path: string): Promise<string | undefined> {
    if (path.split(/[\\/]/).some((part) => part.startsWith('.') || part === 'node_modules')) {
        return;
    }

    const file = join(root, path);

    try {
        const info = await lstat(file);

        if (info.isFile() && info.size <= 500_000 && (await realpath(file)) === file) {
            return await readFile(file, 'utf8');
        }
    } catch {
        // Missing or unreadable startup files must not prevent isolated previews.
    }
}

export function statements(source: string): Statement[] {
    try {
        return parse(source, {
            sourceType: 'module',
            plugins: ['typescript', 'jsx', 'decorators-legacy'],
        }).program.body;
    } catch {
        return [];
    }
}

export function bindings(body: Statement[]): Map<string, Binding> {
    const imports = new Map<string, Binding>();

    for (const statement of body) {
        if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') {
            continue;
        }

        for (const item of statement.specifiers) {
            if (item.type === 'ImportDefaultSpecifier') {
                imports.set(item.local.name, { name: 'default', source: statement.source.value });
            } else if (
                item.type === 'ImportSpecifier' &&
                item.importKind !== 'type' &&
                item.imported.type === 'Identifier'
            ) {
                imports.set(item.local.name, {
                    name: item.imported.name,
                    source: statement.source.value,
                });
            }
        }
    }

    return imports;
}

export async function startup(read: ReadStartup, react: boolean): Promise<Startup> {
    const extensions = react ? ['tsx', 'jsx', 'ts', 'js'] : ['ts', 'js', 'tsx', 'jsx'];
    const manifest = await read('package.json');
    let dependencies = new Set<string>();

    if (manifest) {
        try {
            const pkg = JSON.parse(manifest);
            dependencies = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
        } catch {
            // Imports still work for projects with a non-standard manifest.
        }
    }

    for (const extension of extensions) {
        const main = await read('src/main.' + extension);

        if (main) {
            const body = statements(main);

            return { dependencies, statements: body, imports: bindings(body) };
        }
    }

    return { dependencies, statements: [], imports: new Map() };
}

export function importBinding(binding: Binding, alias: string): string {
    return (
        'import { ' + binding.name + ' as ' + alias + ' } from ' + JSON.stringify(binding.source)
    );
}

export const providerNames = new Set([
    'ThemeProvider',
    'LayoutProvider',
    'SidebarProvider',
    'TooltipProvider',
    'StoreProvider',
    'I18nProvider',
]);

export type ReadStartup = (path: string) => Promise<string | undefined>;

export type ResolveImport = (source: string, importer?: string) => Promise<string | undefined>;

export interface SetupContext {
    root: string;
    component: string;
    main: Startup;
    read: ReadStartup;
    resolveImport: ResolveImport;
    unresolved: Set<string>;
}
