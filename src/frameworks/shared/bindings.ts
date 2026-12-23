import { parse } from '@babel/parser';

import type { Statement } from '@babel/types';

export interface Binding {
    name: string;
    source: string;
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
