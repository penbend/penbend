import { babelParse, compileScript, parse } from '@vue/compiler-sfc';

import type { PropSchema } from '../../core/propShape.ts';
import type { Site } from '../shared/nested.ts';
import type { Node, Statement, TSType } from '@babel/types';

function members(node?: Node): { name: string; value: Node }[] {
    if (node?.type !== 'ObjectExpression') {
        return [];
    }

    return node.properties.flatMap((item) => {
        if (item.type !== 'ObjectProperty' || item.computed) {
            return [];
        }

        let name;

        if (item.key.type === 'Identifier') {
            name = item.key.name;
        } else if (item.key.type === 'StringLiteral') {
            name = item.key.value;
        } else {
            name = '';
        }

        return [{ name, value: item.value }];
    });
}

export function editableVueProp(name: string): boolean {
    return (
        /^[a-zA-Z][\w]{0,80}$/.test(name) &&
        ! (name in Object.prototype) &&
        ! /^(?:on|key$|ref(?:For|Key)?$|is$|class$|style$|innerHTML$|textContent$)/i.test(name)
    );
}

// Inspect compiler-generated runtime prop declarations without executing the component.
// Complex or unresolved declarations remain available for draft export only.
export function declaredProps(
    source: string,
    required?: string[],
    filename?: string,
): NonNullable<Site['props']> {
    const { descriptor } = parse(source, filename ? { filename } : {});

    if (! descriptor.script && ! descriptor.scriptSetup) {
        return {};
    }

    const script = compileScript(descriptor, { id: 'canvas', isProd: false });
    const ast = babelParse(script.content, {
        sourceType: 'module',
        plugins: ['typescript', 'decorators-legacy', 'jsx'],
    });
    const expression = ast.program.body.find(
        (statement) => statement.type === 'ExportDefaultDeclaration',
    )?.declaration;
    const options = expression?.type === 'CallExpression' ? expression.arguments[0] : expression;
    const props = members(options).find((member) => member.name === 'props')?.value;
    const result: NonNullable<Site['props']> = {};

    for (const { name, value } of members(props)) {
        if (! editableVueProp(name)) {
            continue;
        }

        const attributes = members(value);
        const mandatory = attributes.find((member) => member.name === 'required')?.value;

        if (
            mandatory?.type === 'BooleanLiteral' &&
            mandatory.value &&
            ! attributes.some((member) => member.name === 'default')
        ) {
            required?.push(name);
        }

        const type =
            value.type === 'Identifier'
                ? value
                : members(value).find((member) => member.name === 'type')?.value;

        if (type?.type !== 'Identifier') {
            continue;
        }

        if (type.name === 'String') {
            result[name] = 'string';
        }

        if (type.name === 'Boolean') {
            result[name] = 'boolean';
        }

        if (type.name === 'Number') {
            result[name] = 'number';
        }
    }

    return result;
}

interface VueDeclaration {
    body: Statement[];
    annotation?: TSType;
    defaults: Map<string, Node>;
}

export function vueDeclaration(source: string): VueDeclaration {
    const script = parse(source).descriptor.scriptSetup;
    const defaults = new Map<string, Node>();

    if (! script) {
        return { body: [], defaults };
    }

    const { body } = babelParse(script.content, {
        sourceType: 'module',
        plugins: ['typescript', 'jsx'],
    }).program;

    function remember(name: string, node: Node): void {
        if (defaults.has(name)) {
            throw new Error('Ambiguous default for ' + name);
        }

        defaults.set(name, node);
    }

    for (const statement of body) {
        const declarations = statement.type === 'VariableDeclaration' ? statement.declarations : [];
        const expressions = declarations.map((declaration) => ({
            expression: declaration.init,
            pattern: declaration.id as Node | undefined,
        }));

        if (statement.type === 'ExpressionStatement') {
            expressions.push({ expression: statement.expression, pattern: undefined });
        }

        for (const { expression, pattern } of expressions) {
            if (expression?.type !== 'CallExpression' || expression.callee.type !== 'Identifier') {
                continue;
            }

            const wrapped = expression.callee.name === 'withDefaults';
            const props = wrapped ? expression.arguments[0] : expression;

            if (
                props?.type !== 'CallExpression' ||
                props.callee.type !== 'Identifier' ||
                props.callee.name !== 'defineProps'
            ) {
                continue;
            }

            if (wrapped) {
                const values = expression.arguments[1];

                if (
                    values?.type === 'ObjectExpression' &&
                    members(values).length === values.properties.length
                ) {
                    for (const { name, value } of members(values)) {
                        remember(name, value);
                    }
                }
            }

            if (pattern?.type === 'ObjectPattern') {
                for (const item of pattern.properties) {
                    if (
                        item.type === 'ObjectProperty' &&
                        ! item.computed &&
                        item.key.type === 'Identifier' &&
                        item.value.type === 'AssignmentPattern'
                    ) {
                        remember(item.key.name, item.value.right);
                    }
                }
            }

            const runtime = props.arguments[0];

            if (
                runtime?.type === 'ObjectExpression' &&
                members(runtime).length === runtime.properties.length
            ) {
                for (const { name, value } of members(runtime)) {
                    if (
                        value.type !== 'ObjectExpression' ||
                        members(value).length !== value.properties.length
                    ) {
                        continue;
                    }

                    for (const member of members(value)) {
                        if (member.name === 'default') {
                            remember(name, member.value);
                        }
                    }
                }
            }

            const annotation =
                props.typeParameters?.type === 'TSTypeParameterInstantiation'
                    ? props.typeParameters.params[0]
                    : undefined;

            return { body, defaults, annotation };
        }
    }

    return { body, defaults };
}

export function promoteDefaults(
    source: string,
    changes: Record<string, string | number | boolean>,
    schema?: PropSchema,
): string {
    const script = parse(source).descriptor.scriptSetup;

    if (! script) {
        throw new Error('Choose a component with literal defaults.');
    }

    const known = vueDeclaration(source).defaults;
    const types = schema
        ? Object.fromEntries(Object.entries(schema).map(([name, field]) => [name, field.kind]))
        : declaredProps(source);
    const edits = Object.entries(changes).map(([key, value]) => {
        const node = known.get(key);

        if (
            ! node ||
            ! ['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(node.type) ||
            (schema?.[key]?.options && ! schema[key].options!.includes(String(value))) ||
            ! Object.hasOwn(types, key) ||
            types[key] !== typeof value ||
            (typeof value === 'number' && ! Number.isFinite(value)) ||
            String(value).length > 2000
        ) {
            throw new Error('No editable literal default for ' + key + '.');
        }

        return {
            from: script.loc.start.offset + node.start!,
            to: script.loc.start.offset + node.end!,
            value: JSON.stringify(value).replaceAll('<', '\\u003c'),
        };
    });

    for (const edit of edits.sort((first, second) => second.from - first.from)) {
        source = source.slice(0, edit.from) + edit.value + source.slice(edit.to);
    }

    return source;
}
