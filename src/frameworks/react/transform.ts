import { parseExpression } from '@babel/parser';

import { accepts, type PropSchema } from '../../core/propShape.ts';
import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../shared/nested.ts';
import { inspectReact, primitive, reactComponents } from './inspect.ts';

import type { Node } from '@babel/types';

export function promoteReactDefaults(
    source: string,
    changes: Record<string, string | number | boolean>,
    schema?: PropSchema,
    exportName?: string,
): string {
    const component = inspectReact(source, exportName);
    const currentNode = component?.fn;
    const param = currentNode && 'params' in currentNode ? currentNode.params[0] : undefined;

    if (! component || param?.type !== 'ObjectPattern' || ! Object.keys(changes).length) {
        throw new Error('Choose a component with destructured prop defaults.');
    }

    const edits = Object.entries(changes).map(([key, value]) => {
        const property = param.properties.find(
            (property) =>
                property.type === 'ObjectProperty' &&
                ! property.computed &&
                property.key.type === 'Identifier' &&
                property.key.name === key,
        );
        const field = component.fields.find((field) => field.key === key);

        if (
            ! field ||
            (schema?.[key] && ! accepts(schema[key], value)) ||
            field.initial === undefined ||
            field.kind !== typeof value ||
            property?.type !== 'ObjectProperty' ||
            property.value.type !== 'AssignmentPattern' ||
            (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
            (typeof value === 'number' && ! Number.isFinite(value))
        ) {
            throw new Error('Choose a literal prop default.');
        }

        const node = property.value.right;

        return { start: node.start!, end: node.end!, value: JSON.stringify(value) };
    });

    for (const edit of edits.sort((first, second) => second.start - first.start)) {
        source = source.slice(0, edit.start) + edit.value + source.slice(edit.end);
    }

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
): { tag: string; code: string } {
    const component = reactComponents(entry.source).find(
        ({ render }) => render && render.start! <= site.start && render.end! >= site.end,
    );

    if (! component || ! site.tree || site.tree.duplicateBlocked || site.slot) {
        throw new Error('Choose a nested element without IDs, keys or refs.');
    }

    const end = site.tree.end;
    const group = targets(entry).filter(
        (currentSite) => currentSite.start >= site.start && currentSite.start < end,
    );

    if (
        group.some((site) => ! site.element) ||
        Object.keys(edits).some((id) => ! group.some((site) => site.id === id))
    ) {
        throw new Error('Choose native elements without component children.');
    }

    const updated = patchEntry(entry, edits).code;
    let body = updated.slice(site.start, end + updated.length - entry.source.length);
    const props = new Map<string, { type: string; initial?: string; binding?: string }>();
    const replace: { start: number; end: number; key: string }[] = [];

    function check(node: Node): void {
        if (node.type === 'JSXText') {
            return;
        }

        if (node.type === 'JSXExpressionContainer') {
            if (primitive(node.expression) !== undefined) {
                return;
            }

            const key = component!.prop(node.expression);
            const field = component!.fields.find((field) => field.key === key);

            if (! field) {
                throw new Error('Only direct page prop bindings can move into a component.');
            }

            props.set(field.key, {
                type: field.kind,
                binding: body.slice(node.expression.start!, node.expression.end!),
            });
            replace.push({ start: node.start!, end: node.end!, key: field.key });

            return;
        }

        if (node.type !== 'JSXElement' || node.openingElement.name.type !== 'JSXIdentifier') {
            throw new Error('Choose static HTML without nested components.');
        }

        const tag = node.openingElement.name.name;

        if (
            ! /^[a-z][a-z0-9]*$/.test(tag) ||
            /^(script|style|template|textarea|pre|input|select|option)$/.test(tag)
        ) {
            throw new Error('Choose static HTML.');
        }

        for (const currentAttribute of node.openingElement.attributes) {
            if (
                currentAttribute.type !== 'JSXAttribute' ||
                currentAttribute.name.type !== 'JSXIdentifier' ||
                /^(?:on|ref$|key$|id$|dangerouslySetInnerHTML$|src|poster$)/i.test(
                    currentAttribute.name.name,
                )
            ) {
                throw new Error('Choose static attributes without events, references or assets.');
            }

            if (currentAttribute.value && currentAttribute.value.type !== 'StringLiteral') {
                const expr =
                    currentAttribute.value.type === 'JSXExpressionContainer'
                        ? currentAttribute.value.expression
                        : undefined;

                if (
                    primitive(expr) === undefined &&
                    ! (
                        currentAttribute.name.name === 'style' &&
                        expr?.type === 'ObjectExpression' &&
                        expr.properties.every(
                            (property) =>
                                property.type === 'ObjectProperty' &&
                                ! property.computed &&
                                primitive(property.value) !== undefined,
                        )
                    )
                ) {
                    throw new Error('Cannot move a dynamic attribute.');
                }
            }
        }

        const text = node.children[0];

        if (
            node.children.length === 1 &&
            text.type === 'JSXText' &&
            text.value.trim() &&
            ! /[\r\n]/.test(text.value)
        ) {
            let stem;

            if (/^h[1-6]$/.test(tag)) {
                stem = 'title';
            } else if (tag === 'p') {
                stem = 'description';
            } else {
                stem = 'label';
            }

            let key = stem;

            for (
                let index = 2;
                props.has(key) || component!.fields.some((field) => field.key === key);
                index++
            ) {
                key = stem + index;
            }

            props.set(key, { type: 'string', initial: text.value });
            replace.push({ start: text.start!, end: text.end!, key });
        }

        node.children.forEach(check);
    }

    check(parseExpression(body, { plugins: ['jsx', 'typescript'] }));

    for (const replacement of replace.reverse()) {
        body =
            body.slice(0, replacement.start) +
            '{' +
            replacement.key +
            '}' +
            body.slice(replacement.end);
    }

    const fields = [...props];
    const args = fields
        .map(
            ([key, field]) =>
                key + (field.initial === undefined ? '' : ' = ' + JSON.stringify(field.initial)),
        )
        .join(', ');
    const types = path.endsWith('.tsx')
        ? ': { ' + fields.map(([key, field]) => key + '?: ' + field.type).join('; ') + ' }'
        : '';
    const params = fields.length ? '{ ' + args + ' }' + types : '';
    const tag =
        '<' +
        name +
        fields
            .map(([key, field]) => (field.binding ? ' ' + key + '={' + field.binding + '}' : ''))
            .join('') +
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
