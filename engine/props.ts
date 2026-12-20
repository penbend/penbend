import { babelParse, compileScript, parse } from '@vue/compiler-sfc';

import type { Site } from '../resources/ts/preview/nested.ts';
import type { Node } from '@babel/types';

function members(node?: Node) {
    if (node?.type !== 'ObjectExpression') return [];
    return node.properties.flatMap((item) => {
        if (item.type !== 'ObjectProperty' || item.computed) return [];
        const name =
            item.key.type === 'Identifier'
                ? item.key.name
                : item.key.type === 'StringLiteral'
                  ? item.key.value
                  : '';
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
    if (! descriptor.script && ! descriptor.scriptSetup) return {};
    const script = compileScript(descriptor, { id: 'canvas', isProd: false });
    const ast = babelParse(script.content, {
        sourceType: 'module',
        plugins: ['typescript', 'decorators-legacy', 'jsx'],
    });
    const exp = ast.program.body.find((n) => n.type === 'ExportDefaultDeclaration')?.declaration;
    const options = exp?.type === 'CallExpression' ? exp.arguments[0] : exp;
    const props = members(options).find((m) => m.name === 'props')?.value;
    const result: NonNullable<Site['props']> = {};
    for (const { name, value } of members(props)) {
        if (
            ! /^[a-zA-Z][\w]{0,80}$/.test(name) ||
            name in Object.prototype ||
            /^(?:on|key$|ref(?:For|Key)?$|is$|class$|style$|innerHTML$|textContent$)/i.test(name)
        )
            continue;
        const attributes = members(value);
        const mandatory = attributes.find((m) => m.name === 'required')?.value;
        if (
            mandatory?.type === 'BooleanLiteral' &&
            mandatory.value &&
            ! attributes.some((m) => m.name === 'default')
        )
            required?.push(name);
        const type =
            value.type === 'Identifier' ? value : members(value).find((m) => m.name === 'type')?.value;
        if (type?.type !== 'Identifier') continue;
        if (type.name === 'String') result[name] = 'string';
        if (type.name === 'Boolean') result[name] = 'boolean';
        if (type.name === 'Number') result[name] = 'number';
    }
    return result;
}

// Restrict promotion to direct literal defaults in Vue's withDefaults macro.
export function promoteDefaults(source: string, changes: Record<string, string | number | boolean>) {
    const script = parse(source).descriptor.scriptSetup;
    if (! script) throw Error('Choose a component using withDefaults.');
    const ast = babelParse(script.content, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
    const types = declaredProps(source);
    const known = new Map<string, Node>();
    for (const statement of ast.program.body) {
        const expressions =
            statement.type === 'ExpressionStatement'
                ? [statement.expression]
                : statement.type === 'VariableDeclaration'
                  ? statement.declarations.map((d) => d.init)
                  : [];
        for (const call of expressions) {
            if (
                call?.type !== 'CallExpression' ||
                call.callee.type !== 'Identifier' ||
                call.callee.name !== 'withDefaults'
            )
                continue;
            const props = call.arguments[0],
                defaults = call.arguments[1];
            if (
                props?.type !== 'CallExpression' ||
                props.callee.type !== 'Identifier' ||
                props.callee.name !== 'defineProps' ||
                defaults?.type !== 'ObjectExpression' ||
                members(defaults).length !== defaults.properties.length
            )
                continue;
            for (const { name, value } of members(defaults))
                if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(value.type))
                    known.set(name, value);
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
        )
            throw Error('No editable literal default for ' + key + '.');
        return {
            from: script.loc.start.offset + node.start!,
            to: script.loc.start.offset + node.end!,
            value: JSON.stringify(value).replaceAll('<', '\\u003c'),
        };
    });
    for (const edit of edits.sort((a, b) => b.from - a.from))
        source = source.slice(0, edit.from) + edit.value + source.slice(edit.to);
    return source;
}
