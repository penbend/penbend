import { parseExpression } from '@babel/parser';

import { type EntrySource, type NestedValues, patchEntry, type Site, targets } from '../vue/nested.ts';
import { inspectReact, primitive } from './inspect.ts';

import type { Node } from '@babel/types';

export function promoteReactDefaults(source: string, changes: Record<string, string | number | boolean>) {
    const component = inspectReact(source);
    const fn = component?.fn;
    const param = fn && 'params' in fn ? fn.params[0] : undefined;
    if (! component || param?.type !== 'ObjectPattern' || ! Object.keys(changes).length)
        throw Error('Choose a component with destructured prop defaults.');
    const edits = Object.entries(changes).map(([key, value]) => {
        const property = param.properties.find(
            (p) =>
                p.type === 'ObjectProperty' &&
                ! p.computed &&
                p.key.type === 'Identifier' &&
                p.key.name === key,
        );
        const field = component.fields.find((f) => f.key === key);
        if (
            ! field ||
            field.initial === undefined ||
            field.kind !== typeof value ||
            property?.type !== 'ObjectProperty' ||
            property.value.type !== 'AssignmentPattern' ||
            (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
            (typeof value === 'number' && ! Number.isFinite(value))
        )
            throw Error('Choose a literal prop default.');
        const node = property.value.right;
        return { start: node.start!, end: node.end!, value: JSON.stringify(value) };
    });
    for (const edit of edits.sort((a, b) => b.start - a.start))
        source = source.slice(0, edit.start) + edit.value + source.slice(edit.end);
    return source;
}

// Lift only self-contained native markup. Pass direct page props through, and
// turn each static label into an editable default on the new component.
export function extractReact(
    entry: EntrySource,
    site: Site,
    edits: NestedValues,
    name: string,
    path: string,
) {
    const component = inspectReact(entry.source);
    if (! component || ! site.tree || site.tree.duplicateBlocked || site.slot)
        throw Error('Choose a nested element without IDs, keys or refs.');
    const end = site.tree.end;
    const group = targets(entry).filter((s) => s.start >= site.start && s.start < end);
    if (group.some((s) => ! s.element) || Object.keys(edits).some((id) => ! group.some((s) => s.id === id)))
        throw Error('Choose native elements without component children.');
    const updated = patchEntry(entry, edits).code;
    let body = updated.slice(site.start, end + updated.length - entry.source.length);
    const props = new Map<string, { type: string; initial?: string; binding?: string }>();
    const replace: { start: number; end: number; key: string }[] = [];
    function check(node: Node) {
        if (node.type === 'JSXText') return;
        if (node.type === 'JSXExpressionContainer') {
            if (primitive(node.expression) !== undefined) return;
            const key = component!.prop(node.expression);
            const field = component!.fields.find((f) => f.key === key);
            if (! field) throw Error('Only direct page prop bindings can move into a component.');
            props.set(field.key, {
                type: field.kind,
                binding: body.slice(node.expression.start!, node.expression.end!),
            });
            replace.push({ start: node.start!, end: node.end!, key: field.key });
            return;
        }
        if (node.type !== 'JSXElement' || node.openingElement.name.type !== 'JSXIdentifier')
            throw Error('Choose static HTML without nested components.');
        const tag = node.openingElement.name.name;
        if (
            ! /^[a-z][a-z0-9]*$/.test(tag) ||
            /^(script|style|template|textarea|pre|input|select|option)$/.test(tag)
        )
            throw Error('Choose static HTML.');
        for (const a of node.openingElement.attributes) {
            if (
                a.type !== 'JSXAttribute' ||
                a.name.type !== 'JSXIdentifier' ||
                /^(?:on|ref$|key$|id$|dangerouslySetInnerHTML$|src|poster$)/i.test(a.name.name)
            )
                throw Error('Choose static attributes without events, references or assets.');
            if (a.value && a.value.type !== 'StringLiteral') {
                const expr = a.value.type === 'JSXExpressionContainer' ? a.value.expression : undefined;
                if (
                    primitive(expr) === undefined &&
                    ! (
                        a.name.name === 'style' &&
                        expr?.type === 'ObjectExpression' &&
                        expr.properties.every(
                            (p) =>
                                p.type === 'ObjectProperty' &&
                                ! p.computed &&
                                primitive(p.value) !== undefined,
                        )
                    )
                )
                    throw Error('Cannot move a dynamic attribute.');
            }
        }
        const text = node.children[0];
        if (
            node.children.length === 1 &&
            text.type === 'JSXText' &&
            text.value.trim() &&
            ! /[\r\n]/.test(text.value)
        ) {
            const stem = /^h[1-6]$/.test(tag) ? 'title' : tag === 'p' ? 'description' : 'label';
            let key = stem;
            for (let i = 2; props.has(key) || component!.fields.some((f) => f.key === key); i ++)
                key = stem + i;
            props.set(key, { type: 'string', initial: text.value });
            replace.push({ start: text.start!, end: text.end!, key });
        }
        node.children.forEach(check);
    }
    check(parseExpression(body, { plugins: ['jsx', 'typescript'] }));
    for (const r of replace.reverse()) body = body.slice(0, r.start) + '{' + r.key + '}' + body.slice(r.end);
    const fields = [...props];
    const args = fields
        .map(([k, f]) => k + (f.initial === undefined ? '' : ' = ' + JSON.stringify(f.initial)))
        .join(', ');
    const types = path.endsWith('.tsx')
        ? ': { ' + fields.map(([k, f]) => k + '?: ' + f.type).join('; ') + ' }'
        : '';
    const params = fields.length ? '{ ' + args + ' }' + types : '';
    const tag =
        '<' +
        name +
        fields.map(([k, f]) => (f.binding ? ' ' + k + '={' + f.binding + '}' : '')).join('') +
        ' />';
    const code =
        'export default function ' +
        name +
        '(' +
        params +
        ') {\n    return (\n        ' +
        body +
        '\n    );\n}\n';
    return { tag, code };
}
