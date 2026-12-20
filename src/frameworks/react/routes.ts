import { type Binding, bindings, type ReadStartup, type ResolveImport } from '../shared/setup.ts';
import { inspectReact } from './inspect.ts';

import type { JSXElement } from '@babel/types';

interface PageRoute {
    path: string;
    layout: Binding;
}

function children(node: JSXElement): JSXElement[] {
    return node.children.filter(
        (child): child is JSXElement =>
            child.type === 'JSXElement' &&
            child.openingElement.name.type === 'JSXIdentifier' &&
            child.openingElement.name.name === 'Route',
    );
}

function element(node: JSXElement): string | undefined {
    for (const attr of node.openingElement.attributes) {
        if (
            attr.type !== 'JSXAttribute' ||
            attr.name.name !== 'element' ||
            attr.value?.type !== 'JSXExpressionContainer' ||
            attr.value.expression.type !== 'JSXElement'
        ) {
            continue;
        }

        const { name, attributes } = attr.value.expression.openingElement;

        if (name.type === 'JSXIdentifier' && ! attributes.length) {
            return name.name;
        }
    }
}

function staticPath(node: JSXElement): string | undefined {
    for (const attr of node.openingElement.attributes) {
        if (
            attr.type === 'JSXAttribute' &&
            attr.name.name === 'path' &&
            attr.value?.type === 'StringLiteral' &&
            /^\/[\w/-]*$/.test(attr.value.value)
        ) {
            return attr.value.value;
        }
    }
}

// Recreate just one static, unambiguous layout branch. Importing the application
// router would also execute loaders, guards and unrelated page modules.
export async function pageRoute(
    read: ReadStartup,
    component: string,
    resolveImport: ResolveImport,
): Promise<PageRoute | undefined> {
    const source = (await read('src/App.tsx')) ?? (await read('src/App.jsx'));

    if (! source) {
        return;
    }

    let app;

    try {
        app = inspectReact(source);
    } catch {
        return;
    }

    const tree = app?.render;

    if (
        ! app ||
        tree?.type !== 'JSXElement' ||
        tree.openingElement.name.type !== 'JSXIdentifier' ||
        tree.openingElement.name.name !== 'Routes'
    ) {
        return;
    }

    const imports = bindings(app.body);
    const matches: PageRoute[] = [];

    for (const parent of children(tree)) {
        const name = element(parent);
        const layout = name && imports.get(name);

        if (! layout || ! name.endsWith('Layout') || parent.openingElement.attributes.length !== 1) {
            continue;
        }

        for (const route of children(parent)) {
            const path = staticPath(route);
            const page = imports.get(element(route) ?? '');

            if (
                path &&
                page?.name === 'default' &&
                (await resolveImport(page.source)) === component
            ) {
                matches.push({ path, layout });
            }
        }
    }

    if (matches.length === 1 && (await resolveImport(matches[0].layout.source))) {
        return matches[0];
    }
}
