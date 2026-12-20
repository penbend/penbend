import { relative } from 'node:path';

import { traverseFast } from '@babel/types';

import { type SetupContext, statements } from '../shared/setup.ts';

import type { Node, ObjectExpression } from '@babel/types';

function property(object: ObjectExpression, key: string): Node | undefined {
    for (const item of object.properties) {
        if (
            item.type === 'ObjectProperty' &&
            ! item.computed &&
            item.key.type === 'Identifier' &&
            item.key.name === key
        ) {
            return item.value;
        }
    }
}

// Read literal lazy routes without loading the router, guards or other screens.
export async function vueRoute(context: SetupContext, source: string): Promise<string | undefined> {
    const file = await context.resolveImport(source);

    if (! file || ! /\.[jt]s$/.test(file)) {
        return;
    }

    const code = await context.read(relative(context.root, file));

    if (! code) {
        return;
    }

    const routes: { path: string; source: string }[] = [];

    for (const statement of statements(code)) {
        traverseFast(statement, (node) => {
            if (node.type !== 'ObjectExpression') {
                return;
            }

            const path = property(node, 'path');
            const load = property(node, 'component');

            if (
                path?.type !== 'StringLiteral' ||
                ! /^\/[\w/-]*$/.test(path.value) ||
                load?.type !== 'ArrowFunctionExpression'
            ) {
                return;
            }

            const body = load.body;

            if (
                body.type === 'CallExpression' &&
                body.callee.type === 'Import' &&
                body.arguments[0]?.type === 'StringLiteral'
            ) {
                routes.push({ path: path.value, source: body.arguments[0].value });
            }
        });
    }

    const matches: string[] = [];

    for (const route of routes) {
        if ((await context.resolveImport(route.source, file)) === context.component) {
            matches.push(route.path);
        }
    }

    return matches.length === 1 ? matches[0] : undefined;
}
