import {
    type Binding,
    importBinding,
    providerNames,
    type SetupContext,
    type Startup,
} from '../shared/setup.ts';
import { pageRoute } from './routes.ts';

import type { JSXElement } from '@babel/types';

function renderTree(main: Startup): JSXElement | undefined {
    for (const statement of main.statements) {
        if (
            statement.type !== 'ExpressionStatement' ||
            statement.expression.type !== 'CallExpression'
        ) {
            continue;
        }

        const { callee, arguments: args } = statement.expression;

        if (
            callee.type === 'MemberExpression' &&
            callee.property.type === 'Identifier' &&
            callee.property.name === 'render' &&
            args[0]?.type === 'JSXElement'
        ) {
            return args[0];
        }
    }
}

function provider(binding: Binding, local: string): Binding | undefined {
    const { source, name } = binding;

    if (source === 'react-router' || source === 'react-router-dom') {
        if (['BrowserRouter', 'HashRouter', 'MemoryRouter'].includes(name)) {
            return { source, name: 'MemoryRouter' };
        }
    }

    if (name === 'HelmetProvider' && source === 'react-helmet-async') {
        return binding;
    }

    if (providerNames.has(name === 'default' ? local : name)) {
        return binding;
    }
}

// Only follow the single wrapper chain around the root. A provider with
// application-specific props needs an explicit preview setup.
export async function reactSetup(context: SetupContext): Promise<string | undefined> {
    const { main, resolveImport, unresolved } = context;
    let router: Binding | undefined;
    let node = renderTree(main);
    const imports: string[] = [];
    const wrappers: string[] = [];

    while (node) {
        const { name, attributes } = node.openingElement;
        const children: JSXElement[] = node.children.filter((child) => child.type === 'JSXElement');

        if (children.length !== 1) {
            break;
        }

        node = children[0];

        if (name.type !== 'JSXIdentifier') {
            continue;
        }

        const imported = main.imports.get(name.name);
        const binding = imported && provider(imported, name.name);

        if (! binding || attributes.length || ! (await resolveImport(binding.source))) {
            if (name.name.endsWith('Provider') || binding) {
                unresolved.add(name.name);
            }

            continue;
        }

        if (binding.name === 'MemoryRouter') {
            if (router) {
                continue;
            }

            router = binding;
        }

        const alias = 'Wrapper' + wrappers.length;
        imports.push(importBinding(binding, alias));
        wrappers.push(alias);
    }

    if (! wrappers.length) {
        return;
    }

    let initial = 'render()';
    let options = 'null';

    if (
        router &&
        node?.openingElement.name.type === 'JSXIdentifier' &&
        node.openingElement.name.name === 'App'
    ) {
        const route = await pageRoute(context.read, context.component, resolveImport);

        if (route) {
            imports.push(importBinding(route.layout, 'Layout'));
            imports.push('import { Routes, Route } from ' + JSON.stringify(router.source));
            const path = JSON.stringify(route.path);
            options = 'wrapper === MemoryRouter ? { initialEntries: [' + path + '] } : null';
            imports.push(importBinding(router, 'MemoryRouter'));
            initial =
                'h(Routes, null, h(Route, { element: h(Layout) }, h(Route, { path: ' +
                path +
                ', element: render() })))';
        }
    }

    return [
        ...imports,
        'export default function setup(React, context) {',
        '    const h = React.createElement',
        '    const wrappers = [' + wrappers.join(', ') + ']',
        '    context.wrap = render => wrappers.reduceRight(',
        '        (child, wrapper) => h(wrapper, ' + options + ', child), ' + initial + ')',
        '}',
    ].join('\n');
}
