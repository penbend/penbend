import { NodeTypes } from '@vue/compiler-dom';
import { parse as parseComponent } from '@vue/compiler-sfc';

import {
    type Binding,
    bindings,
    importBinding,
    providerNames,
    type SetupContext,
    type Startup,
    statements,
} from '../shared/setup.ts';
import { vueRoute } from './routes.ts';

import type { CallExpression, Node } from '@babel/types';
import type { ElementNode, TemplateChildNode } from '@vue/compiler-dom';

function shellProviders(source: string, unresolved: Set<string>): Binding[] {
    const { descriptor, errors } = parseComponent(source);

    if (errors.length || ! descriptor.template || descriptor.template.lang) {
        return [];
    }

    const script = descriptor.scriptSetup ?? descriptor.script;
    const imports = bindings(statements(script?.content ?? ''));
    const providers: Binding[] = [];
    let nodes: TemplateChildNode[] = descriptor.template.ast?.children ?? [];

    while (nodes.length) {
        const children: ElementNode[] = nodes.filter((child) => child.type === NodeTypes.ELEMENT);

        if (children.length !== 1) {
            break;
        }

        const child = children[0];
        const binding = imports.get(child.tag);

        if (binding && ! child.props.length && providerNames.has(child.tag)) {
            providers.push(binding);
        } else if (child.tag.endsWith('Provider')) {
            unresolved.add(child.tag);
        }

        nodes = child.children;
    }

    return providers;
}

interface Registrations {
    components: CallExpression[];
    plugins: Node[];
}

function registrations(main: Startup): Registrations {
    const components: CallExpression[] = [];
    const plugins: Node[] = [];
    const variables = new Map<string, Node>();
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

        const plugin = node.arguments[0];

        if (property.name === 'use' && plugin) {
            plugins.push(
                plugin.type === 'Identifier' ? (variables.get(plugin.name) ?? plugin) : plugin,
            );
        }

        return true;
    }

    for (const statement of main.statements) {
        if (statement.type === 'VariableDeclaration') {
            for (const declaration of statement.declarations) {
                if (declaration.id.type === 'Identifier' && declaration.init) {
                    variables.set(declaration.id.name, declaration.init);

                    if (collect(declaration.init)) {
                        applications.add(declaration.id.name);
                    }
                }
            }
        } else if (statement.type === 'ExpressionStatement') {
            collect(statement.expression);
        }
    }

    return { components, plugins };
}

// Copy only literal locale data. Never replay calls or evaluate user expressions.
function literal(node: Node): unknown {
    if (
        node.type === 'StringLiteral' ||
        node.type === 'BooleanLiteral' ||
        node.type === 'NumericLiteral'
    ) {
        return node.value;
    }

    if (node.type !== 'ObjectExpression') {
        return;
    }

    const result: Record<string, unknown> = Object.create(null);

    for (const property of node.properties) {
        if (property.type !== 'ObjectProperty' || property.computed) {
            return;
        }

        const key = property.key;

        if (key.type !== 'Identifier' && key.type !== 'StringLiteral') {
            return;
        }

        const value = literal(property.value);

        if (value === undefined) {
            return;
        }

        result[key.type === 'Identifier' ? key.name : key.value] = value;
    }

    return result;
}

export async function vueSetup(context: SetupContext): Promise<string | undefined> {
    const { main, resolveImport, unresolved } = context;
    const imports: string[] = [];
    const setup: string[] = [];
    const app = await context.read('src/App.vue');
    const providers = app ? shellProviders(app, unresolved) : [];
    const { components, plugins } = registrations(main);

    if (main.dependencies.has('vue-router') && ! (await resolveImport('vue-router'))) {
        unresolved.add('vue-router');
    } else if (main.dependencies.has('vue-router')) {
        imports.push('import { createRouter, createMemoryHistory } from "vue-router"');
        const router = plugins.find(
            (plugin) => plugin.type === 'Identifier' && plugin.name === 'router',
        );
        const binding = router?.type === 'Identifier' && main.imports.get(router.name);
        const path = binding && (await vueRoute(context, binding.source));
        setup.push('const router = createRouter({ history: createMemoryHistory(), routes: [] })');
        setup.push('app.use(router)');

        if (path) {
            setup.push('await router.replace(' + JSON.stringify(path) + ')');
        }
    }

    const installed = new Set<string>();

    for (const plugin of plugins) {
        if (plugin.type !== 'CallExpression' || plugin.callee.type !== 'Identifier') {
            continue;
        }

        const binding = main.imports.get(plugin.callee.name);

        if (! binding || installed.has(binding.source)) {
            continue;
        }

        if (binding.source === 'pinia' && binding.name === 'createPinia') {
            if (await resolveImport('pinia')) {
                imports.push('import { createPinia } from "pinia"');
                setup.push('app.use(createPinia())');
                installed.add(binding.source);
            } else {
                unresolved.add('pinia');
            }
        }

        if (binding.source === 'vue-i18n' && binding.name === 'createI18n') {
            const options = plugin.arguments[0] && JSON.stringify(literal(plugin.arguments[0]));

            if (options && (await resolveImport('vue-i18n'))) {
                imports.push('import { createI18n } from "vue-i18n"');
                setup.push('app.use(createI18n(' + options + '))');
                installed.add(binding.source);
            } else {
                unresolved.add('vue-i18n');
            }
        }
    }

    for (const call of components) {
        const [name, component] = call.arguments;

        if (name?.type !== 'StringLiteral' || component?.type !== 'Identifier') {
            continue;
        }

        const binding = main.imports.get(component.name);

        if (! binding || ! (await resolveImport(binding.source))) {
            unresolved.add(name.value);
            continue;
        }

        const alias = 'Global' + imports.length;
        imports.push(importBinding(binding, alias));
        setup.push('app.component(' + JSON.stringify(name.value) + ', ' + alias + ')');
    }

    if (providers.length) {
        imports.push('import { h } from "vue"');
        let child = 'render';

        for (const provider of providers.reverse()) {
            if (! (await resolveImport(provider.source))) {
                unresolved.add(provider.source);
                continue;
            }

            const alias = 'Wrapper' + imports.length;
            imports.push(importBinding(provider, alias));
            child = '() => h(' + alias + ', null, ' + child + ')';
        }

        setup.push('context.wrap = render => (' + child + ')()');
    }

    if (! setup.length) {
        return;
    }

    return [...imports, 'export default async function setup(app, context) {', ...setup, '}'].join(
        '\n',
    );
}
