import { NodeTypes } from '@vue/compiler-dom';
import { parse as parseComponent } from '@vue/compiler-sfc';

import {
    type Binding,
    bindings,
    importBinding,
    provider,
    type SetupContext,
    type Startup,
    statements,
} from '../shared/setup.ts';

import type { CallExpression, Node } from '@babel/types';
import type { ElementNode, TemplateChildNode } from '@vue/compiler-dom';

function providers(source: string, unresolved: Set<string>): Binding[] {
    const { descriptor, errors } = parseComponent(source);

    if (errors.length || ! descriptor.template || descriptor.template.lang) {
        return [];
    }

    const script = descriptor.scriptSetup ?? descriptor.script;
    const imports = bindings(statements(script?.content ?? ''));
    const wrappers: Binding[] = [];
    let nodes: TemplateChildNode[] = descriptor.template.ast?.children ?? [];

    while (nodes.length) {
        const children: ElementNode[] = nodes.filter((child) => child.type === NodeTypes.ELEMENT);

        if (children.length !== 1) {
            break;
        }

        const child = children[0];
        const binding = imports.get(child.tag);

        if (provider(child.tag, binding)) {
            if (binding && ! child.props.length) {
                wrappers.push(binding);
            } else {
                unresolved.add(child.tag);
            }
        }

        nodes = child.children;
    }

    return wrappers;
}

function registrations(main: Startup): CallExpression[] {
    const components: CallExpression[] = [];
    const applications = new Set<string>();

    function collect(node: Node): boolean {
        if (node.type === 'Identifier') {
            return applications.has(node.name);
        }

        if (node.type !== 'CallExpression') {
            return false;
        }

        if (node.callee.type === 'Identifier') {
            const binding = main.imports.get(node.callee.name);

            return binding?.source === 'vue' && binding.name === 'createApp';
        }

        if (node.callee.type !== 'MemberExpression') {
            return false;
        }

        const { object, property } = node.callee;

        if (! collect(object) || property.type !== 'Identifier') {
            return false;
        }

        if (property.name === 'component') {
            components.push(node);
        }

        return true;
    }

    for (const statement of main.statements) {
        if (statement.type === 'VariableDeclaration') {
            for (const declaration of statement.declarations) {
                if (declaration.id.type === 'Identifier' && declaration.init) {
                    if (collect(declaration.init)) {
                        applications.add(declaration.id.name);
                    }
                }
            }
        } else if (statement.type === 'ExpressionStatement') {
            collect(statement.expression);
        }
    }

    return components;
}

export async function vueSetup(context: SetupContext): Promise<string | undefined> {
    const { main, local, unresolved } = context;
    const imports: string[] = [];
    const setup: string[] = [];
    const app = await context.read('src/App.vue');
    const wrappers = app ? providers(app, unresolved) : [];

    for (const call of registrations(main)) {
        const [name, component] = call.arguments;

        if (name?.type !== 'StringLiteral' || component?.type !== 'Identifier') {
            continue;
        }

        const binding = main.imports.get(component.name);

        if (! binding || ! (await local(binding.source))) {
            unresolved.add(name.value);
            continue;
        }

        const alias = 'Global' + imports.length;
        imports.push(importBinding(binding, alias));
        setup.push('app.component(' + JSON.stringify(name.value) + ', ' + alias + ')');
    }

    if (wrappers.length) {
        imports.push('import { h } from "vue"');
        let child = 'render';

        for (const wrapper of wrappers.reverse()) {
            if (! (await local(wrapper.source))) {
                unresolved.add(wrapper.source);
                continue;
            }

            const alias = 'Wrapper' + imports.length;
            imports.push(importBinding(wrapper, alias));
            child = '() => h(' + alias + ', null, ' + child + ')';
        }

        setup.push('context.wrap = render => (' + child + ')()');
    }

    if (! setup.length) {
        return;
    }

    return [...imports, 'export default function setup(app, context) {', ...setup, '}'].join('\n');
}
