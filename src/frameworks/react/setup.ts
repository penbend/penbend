import { importBinding, provider, type SetupContext, type Startup } from '../shared/setup.ts';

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

// Only follow the single wrapper chain around the root. A provider with
// application-specific props needs an explicit preview setup.
export async function reactSetup(context: SetupContext): Promise<string | undefined> {
    const { main, local, unresolved } = context;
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

        const binding = main.imports.get(name.name);

        if (! provider(name.name, binding)) {
            continue;
        }

        if (! binding || attributes.length || ! (await local(binding.source))) {
            unresolved.add(name.name);
            continue;
        }

        const alias = 'Wrapper' + wrappers.length;
        imports.push(importBinding(binding, alias));
        wrappers.push(alias);
    }

    if (! wrappers.length) {
        return;
    }

    return [
        ...imports,
        'export default function setup(React, context) {',
        '    const h = React.createElement',
        '    const wrappers = [' + wrappers.join(', ') + ']',
        '    context.wrap = render => wrappers.reduceRight(',
        '        (child, wrapper) => h(wrapper, null, child), render())',
        '}',
    ].join('\n');
}
