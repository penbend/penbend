import { babelParse, compileScript, parse } from '@vue/compiler-sfc';

import type { Site } from './nested.ts';
import type { Node } from '@babel/types';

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
        if (
            ! /^[a-zA-Z][\w]{0,80}$/.test(name) ||
            name in Object.prototype ||
            /^(?:on|key$|ref(?:For|Key)?$|is$|class$|style$|innerHTML$|textContent$)/i.test(name)
        ) {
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

// Restrict promotion to direct literal defaults in Vue's withDefaults macro.
export function promoteDefaults(
    source: string,
    changes: Record<string, string | number | boolean>,
): string {
    const script = parse(source).descriptor.scriptSetup;

    if (! script) {
        throw new Error('Choose a component using withDefaults.');
    }

    const ast = babelParse(script.content, {
        sourceType: 'module',
        plugins: ['typescript', 'jsx'],
    });
    const types = declaredProps(source);
    const known = new Map<string, Node>();

    for (const statement of ast.program.body) {
        let expressions: (Node | null | undefined)[];

        if (statement.type === 'ExpressionStatement') {
            expressions = [statement.expression];
        } else if (statement.type === 'VariableDeclaration') {
            expressions = statement.declarations.map((declaration) => declaration.init);
        } else {
            expressions = [];
        }

        for (const call of expressions) {
            if (
                call?.type !== 'CallExpression' ||
                call.callee.type !== 'Identifier' ||
                call.callee.name !== 'withDefaults'
            ) {
                continue;
            }

            const props = call.arguments[0];
            const defaults = call.arguments[1];

            if (
                props?.type !== 'CallExpression' ||
                props.callee.type !== 'Identifier' ||
                props.callee.name !== 'defineProps' ||
                defaults?.type !== 'ObjectExpression' ||
                members(defaults).length !== defaults.properties.length
            ) {
                continue;
            }

            for (const { name, value } of members(defaults)) {
                if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(value.type)) {
                    known.set(name, value);
                }
            }
        }
    }

    const edits = Object.entries(changes).map(([key, value]) => {
        const node = known.get(key);

        if (
            ! node ||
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
