import { simpleStyle, type StaticStyle } from '../../core/elementStyle.ts';
import { type LiteralRange, literalValue } from '../shared/literal.ts';
import { type EntrySource, type Site, type TextSource } from '../shared/nested.ts';
import { itemProperty, repetition, type Repetition } from '../shared/repetition.ts';
import { signature } from '../shared/signature.ts';
import { inspectReact, primitive } from './inspect.ts';
import { editableProp, type JSXSite } from './patch.ts';

import type { ClassList, ElementClasses } from '../../core/utilities.ts';
import type { Expression, JSXAttribute, JSXElement, JSXEmptyExpression, Node } from '@babel/types';

type Utilities = (
    value: string,
    style?: StaticStyle,
    container?: boolean,
    root?: boolean,
) => ElementClasses;

interface Marker {
    at: number;
    text: string;
}

interface Identity {
    name: string;
    id: string;
}

type Component = NonNullable<ReturnType<typeof inspectReact>>;

const containers = ['div', 'main', 'section', 'article', 'aside', 'footer', 'header', 'nav'];

function attribute(
    currentAttribute: JSXAttribute,
): JSXEmptyExpression | Expression | null | undefined {
    return currentAttribute.value?.type === 'JSXExpressionContainer'
        ? currentAttribute.value.expression
        : currentAttribute.value;
}

// Keep CSS for the shared token/utility inspector and exact value ranges for JSX writes.
function styleObject(currentAttribute: JSXAttribute, jsx: JSXSite): StaticStyle | undefined {
    const object = attribute(currentAttribute);

    if (object?.type !== 'ObjectExpression') {
        return;
    }

    const members: NonNullable<JSXSite['style']>['members'] = {};
    let value = '';

    for (const property of object.properties) {
        if (property.type !== 'ObjectProperty' || property.computed || property.shorthand) {
            return;
        }

        let key;

        if (property.key.type === 'Identifier') {
            key = property.key.name;
        } else if (property.key.type === 'StringLiteral') {
            key = property.key.value;
        } else {
            key = '';
        }

        const item = primitive(property.value);

        if (
            ! /^(?:[a-z][a-zA-Z0-9]*|--[\w-]+)$/.test(key) ||
            (typeof item !== 'number' && typeof item !== 'string') ||
            String(item).includes(';')
        ) {
            return;
        }

        const css = key.startsWith('--')
            ? key
            : key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());

        if (css in members) {
            return;
        }

        members[css] = { start: property.value.start!, end: property.value.end! };
        value += css + ': ' + item + '; ';
    }

    if (! simpleStyle(value)) {
        return;
    }

    jsx.style = { insert: object.properties.at(-1)?.end ?? object.start! + 1, members };

    return { start: currentAttribute.start!, end: currentAttribute.end!, value: value.trim() };
}

function classesFor(
    currentAttribute: JSXAttribute | undefined,
    site: Site,
    utilities: Utilities,
    container: boolean,
    root: boolean,
): ClassList | undefined {
    const value = currentAttribute ? primitive(attribute(currentAttribute)) : '';

    if (typeof value !== 'string' || (! currentAttribute && ! container && ! root)) {
        return;
    }

    const styled = utilities(value, site.element?.style, container, root);

    if (! styled.fields.length && ! styled.classStyles.length) {
        return;
    }

    return {
        value,
        ...styled,
        attrStart: currentAttribute?.start ?? site.insert,
        start: currentAttribute?.value?.start ?? site.insert,
        end: currentAttribute?.value?.end ?? site.insert,
        missing: ! currentAttribute,
    };
}

function label(
    node: JSXElement,
    component: Component,
    source: string,
    jsx: JSXSite,
): TextSource | undefined {
    const parts = node.children.filter((child) => child.type !== 'JSXText' || child.value.trim());

    if (parts.length !== 1) {
        return;
    }

    const part = parts[0];
    const close = node.end!;

    if (part.type === 'JSXText' && part.value.trim().length <= 2000) {
        const raw = source.slice(part.start!, part.end!);
        const start = part.start! + raw.length - raw.trimStart().length;
        const end = part.end! - raw.length + raw.trimEnd().length;

        return { kind: 'literal', start, end, close, value: part.value.trim() };
    }

    if (part.type !== 'JSXExpressionContainer') {
        return;
    }

    const expression = part.expression;
    const key = component.prop(expression);

    if (key && (editableProp(key) || key === 'children')) {
        return { kind: 'prop', key };
    }

    if (
        expression.type === 'StringLiteral' &&
        expression.value.trim() &&
        expression.value.length <= 2000
    ) {
        jsx.textExpression = true;

        return {
            kind: 'literal',
            start: expression.start!,
            end: expression.end!,
            close,
            value: expression.value,
        };
    }
}

// React Compiler may cache the entire return expression. Read the draft once
// at the top of the entry component and pass it to every editable JSX site.
// Keeping each element's type intact matters for libraries that inspect children.
function subscribeToDraft(fn: Node, name: string, edits: Marker[]): void {
    if (
        fn.type !== 'FunctionDeclaration' &&
        fn.type !== 'FunctionExpression' &&
        fn.type !== 'ArrowFunctionExpression'
    ) {
        return;
    }

    const read = 'const ' + name + ' = window.useCanvasDraft();';
    const body = fn.body;

    if (body.type === 'BlockStatement') {
        const directive = body.directives.at(-1);
        const at = directive ? directive.end! : body.start! + 1;
        edits.unshift({ at, text: directive ? ';' + read : read });

        return;
    }

    // A concise arrow can include parentheses outside the expression range.
    const start = body.extra?.parenStart;
    edits.unshift({
        at: typeof start === 'number' ? start : body.start!,
        text: '{' + read + 'return (',
    });
    edits.push({ at: fn.end!, text: ');}' });
}

function scan(
    source: string,
    utilities?: Utilities,
    identities?: Identity[],
    direct?: Component,
): { entry: EntrySource; edits: Marker[]; imports: Map<string, string> } {
    const entry: EntrySource = { source, framework: 'react', sites: [], elements: [] };
    const imports = new Map<string, string>();
    const exports = new Map<string, string>();
    const edits: Marker[] = [];
    const component = direct ?? inspectReact(source);

    if (! component || /\$canvas(?:Node|Root)\b|data-canvas-prop\b/.test(source)) {
        return { entry, edits, imports };
    }

    let draft = '__penbendDraft';

    if (source.includes(draft)) {
        const names = new Set(source.match(/__penbendDraft\d*/g));

        for (let index = 1; names.has(draft); index++) {
            draft = '__penbendDraft' + index;
        }
    }

    if (component.children) {
        entry.slots = { default: '' };
    }

    for (const declaration of component.body) {
        if (
            declaration.type !== 'ImportDeclaration' ||
            declaration.importKind === 'type' ||
            declaration.source.value === 'react'
        ) {
            continue;
        }

        for (const spec of declaration.specifiers) {
            if (
                spec.type === 'ImportNamespaceSpecifier' ||
                (spec.type === 'ImportSpecifier' && spec.importKind === 'type')
            ) {
                continue;
            }

            const name = spec.local.name;

            if (! /^[A-Z]/.test(name)) {
                continue;
            }

            imports.set(name, declaration.source.value);

            if (spec.type === 'ImportDefaultSpecifier') {
                exports.set(name, 'default');
            } else {
                exports.set(
                    name,
                    spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value,
                );
            }
        }
    }

    const version = signature(source);

    function siteFor(node: JSXElement, depth: number, root: boolean): Site | undefined {
        const opening = node.openingElement;

        if (opening.name.type !== 'JSXIdentifier') {
            return;
        }

        const name = opening.name.name;
        const native =
            /^[a-z][a-zA-Z0-9]*$/.test(name) && ! ['script', 'style', 'template'].includes(name);

        if (! native && ! imports.has(name)) {
            return;
        }

        const insert =
            opening.attributes.at(-1)?.end ?? opening.typeParameters?.end ?? opening.name.end!;
        const jsx: JSXSite = { openingEnd: opening.end! };
        const site: Site = {
            id: '',
            name,
            start: node.start!,
            insert,
            line: node.loc!.start.line,
            attrs: [],
            jsx,
        };
        const currentAttributes = new Map<string, JSXAttribute>();

        for (const currentAttribute of opening.attributes) {
            if (currentAttribute.type === 'JSXSpreadAttribute' && direct && native) {
                continue;
            }

            if (
                currentAttribute.type !== 'JSXAttribute' ||
                currentAttribute.name.type !== 'JSXIdentifier'
            ) {
                return;
            }

            const key = currentAttribute.name.name;

            if (
                currentAttributes.has(key) ||
                ['children', 'dangerouslySetInnerHTML'].includes(key)
            ) {
                return;
            }

            currentAttributes.set(key, currentAttribute);

            if (! native) {
                const ranges: LiteralRange[] = [];
                const literal = literalValue(attribute(currentAttribute), ranges);
                const locked =
                    ! editableProp(key) || (!! currentAttribute.value && literal === undefined);

                if (! locked && typeof literal !== 'object') {
                    const value = currentAttribute.value
                        ? primitive(attribute(currentAttribute))
                        : true;
                    jsx.literals ??= {};

                    if (typeof value === 'string') {
                        jsx.literals[key] = 'string';
                    } else {
                        jsx.literals[key] = typeof value === 'number' ? 'number' : 'boolean';
                    }
                }

                site.attrs.push({
                    key,
                    raw: key,
                    ...(typeof literal === 'object' ? { literal, ranges } : {}),
                    start: currentAttribute.start!,
                    end: currentAttribute.end!,
                    locked,
                });
            }
        }

        const text = label(node, component!, source, jsx);

        if (native) {
            const styleAttr = currentAttributes.get('style');
            const style = styleAttr && styleObject(styleAttr, jsx);

            if (styleAttr && ! style && ! direct) {
                return;
            }

            site.element = { depth, style };

            if (! ['textarea', 'option', 'title', 'pre'].includes(name)) {
                site.element.text = text;
            }

            const container =
                ! opening.selfClosing && [...containers, 'form', 'ul', 'ol', 'li'].includes(name);

            if (utilities) {
                site.element.classes = classesFor(
                    currentAttributes.get('className'),
                    site,
                    utilities,
                    container,
                    root,
                );
            }
        } else {
            site.importName = exports.get(name);

            if (! node.children.length) {
                site.componentEnd = node.end!;
            }

            site.slotTemplates = opening.selfClosing
                ? {}
                : { default: node.children.length ? null : node.closingElement!.start! };

            if (text?.kind === 'literal') {
                site.slotText = text;
            }
        }

        return site;
    }

    let repeatCount = 0;
    const counts = { e: 0, c: 0 };

    // Only follow keyed JSX returned directly by a map callback.
    function mappedRow(node: Node, depth: number, parent: Site | undefined, slot: boolean): void {
        if (
            node.type !== 'CallExpression' ||
            node.callee.type !== 'MemberExpression' ||
            node.callee.computed ||
            node.callee.property.type !== 'Identifier' ||
            node.callee.property.name !== 'map'
        ) {
            return;
        }

        const callback = node.arguments[0];

        if (
            callback?.type !== 'ArrowFunctionExpression' ||
            callback.body.type !== 'JSXElement' ||
            callback.params[0]?.type !== 'Identifier'
        ) {
            return;
        }

        const key = callback.body.openingElement.attributes.find(
            (prop) => prop.type === 'JSXAttribute' && prop.name.name === 'key',
        );

        if (key?.type !== 'JSXAttribute' || key.value?.type !== 'JSXExpressionContainer') {
            return;
        }

        const expression = key.value.expression;
        const loop = repetition(
            callback.params[0].name,
            source.slice(expression.start!, expression.end!),
        );

        if (loop) {
            visit(callback.body, depth, parent, undefined, false, slot, loop);
        }
    }

    // Expressions can own selectable nodes but never movable sibling ranges.
    function visit(
        node: Node,
        depth = 0,
        parent?: Site,
        index?: number,
        child = false,
        slot = false,
        loop?: Repetition,
    ): boolean {
        if (node.type === 'CallExpression' && ! direct && ! loop) {
            mappedRow(node, depth, parent, slot);

            return true;
        }

        if (node.type === 'JSXExpressionContainer') {
            visit(node.expression, depth, parent, undefined, false, slot, loop);

            return (
                node.expression.type !== 'JSXEmptyExpression' &&
                primitive(node.expression) === undefined &&
                ! component!.prop(node.expression)
            );
        }

        if (node.type === 'ConditionalExpression') {
            visit(node.consequent, depth, parent, undefined, false, slot, loop);
            visit(node.alternate, depth, parent, undefined, false, slot, loop);

            return true;
        }

        if (node.type === 'LogicalExpression') {
            visit(node.right, depth, parent, undefined, false, slot, loop);

            return true;
        }

        if (node.type === 'JSXFragment') {
            for (const part of node.children) {
                visit(part, depth, parent, undefined, true, slot, loop);
            }

            return true;
        }

        if (node.type !== 'JSXElement') {
            return false;
        }

        const root = node === component!.render;
        const site = siteFor(node, depth, root);
        let suffix = '';

        if (site) {
            const group = site.element ? entry.elements : entry.sites;
            const ordinal = entry.sites.length + entry.elements.length;

            if (identities && identities[ordinal]?.name !== site.name) {
                throw new Error('Cannot safely match layers after this edit.');
            }

            const prefix = site.element ? 'e' : 'c';
            const token = loop ? 'loop' + repeatCount++ : prefix + counts[prefix]++;
            site.id = identities?.[ordinal].id ?? token + '_' + version;

            if (loop) {
                site.repeated = true;
            }

            group.push(site);

            if (parent) {
                site.selectionParent = parent.id;
            }

            if (slot) {
                site.slot = 'default';
            }

            if (index !== undefined) {
                site.tree = { parent: parent?.start ?? -1, index, end: node.end! };

                if (site.element && containers.includes(site.name) && node.closingElement) {
                    site.tree.close = node.closingElement.start!;
                }
            }

            if (! direct) {
                edits.push({
                    at: site.start,
                    text:
                        (child ? '{' : '') + 'window.$canvasNode(' + JSON.stringify(site.id) + ', ',
                });
                suffix =
                    (site.element ? ', null' : ', ' + JSON.stringify(site.name)) +
                    ', ' +
                    draft +
                    (loop ? ', ' + loop.key : '') +
                    ')' +
                    (child ? '}' : '');
            } else if (root && site.element) {
                edits.push({ at: site.start, text: 'window.$canvasRoot(' });
                suffix = ')';
            }

            if (direct && site.element) {
                const marker = version + ':' + ordinal;
                const text = loop
                    ? ` data-canvas-scope={window.$canvasItem('${marker}', ${loop.key})}`
                    : ` data-canvas-scope="${marker}"`;
                edits.push({ at: site.insert, text });
            }

            const text = site.element?.text;
            const outlet =
                site.element &&
                node.children.some(
                    (part) =>
                        part.type === 'JSXExpressionContainer' &&
                        component!.prop(part.expression) === 'children',
                );
            let key;

            if (outlet) {
                key = 'children';
            } else if (text?.kind === 'prop') {
                key = text.key;
            } else {
                key = undefined;
            }

            if (key) {
                edits.push({ at: site.insert, text: ' data-canvas-prop="' + key + '"' });
            }
        }

        let blocked = node.openingElement.attributes.some(
            (attribute) =>
                attribute.type !== 'JSXAttribute' ||
                attribute.name.type !== 'JSXIdentifier' ||
                ['id', 'key', 'ref'].includes(attribute.name.name),
        );
        let count = 0;
        const container = site?.tree?.close !== undefined;

        const expressions = node.children.filter((part) => part.type === 'JSXExpressionContainer');

        for (const part of node.children) {
            if (
                ! direct &&
                site &&
                expressions.length === 1 &&
                part.type === 'JSXExpressionContainer'
            ) {
                const { start, end } = part.expression;

                const label = loop
                    ? itemProperty(loop.item, source.slice(start!, end!))
                    : site.element &&
                      ! site.element.text &&
                      ! ['textarea', 'option', 'title', 'pre'].includes(site.name) &&
                      node.children.length === 1 &&
                      part.expression.type === 'Identifier';

                if (label) {
                    const address = loop
                        ? `window.$canvasItem('${site.id}', ${loop.key})`
                        : `'${site.id}'`;
                    site.itemLabel = true;
                    edits.push({ at: start!, text: `window.$canvasLabel(${address}, ` });
                    edits.push({ at: end!, text: ', ' + draft + '.itemLabels)' });
                }
            }

            if (part.type === 'JSXText' && ! part.value.trim()) {
                continue;
            }

            if (
                visit(
                    part,
                    depth + 1,
                    site ?? parent,
                    container ? count : undefined,
                    true,
                    slot || (!! site && ! site.element),
                    loop,
                )
            ) {
                blocked = true;
            }

            count++;
        }

        if (site?.tree) {
            if (blocked) {
                site.tree.duplicateBlocked = true;
            }

            if (container) {
                site.tree.childCount = count;
            }
        }

        if (suffix) {
            edits.push({ at: node.end!, text: suffix });
        }

        return blocked;
    }

    if (component.render) {
        visit(component.render, 0, undefined, 0);
    }

    if (! direct && edits.length && component.fn) {
        subscribeToDraft(component.fn, draft, edits);
    }

    if (identities && identities.length !== entry.sites.length + entry.elements.length) {
        throw new Error('Cannot safely match layers after this edit.');
    }

    return { entry, edits, imports };
}

function marked(source: string, edits: Marker[]): string {
    let code = '';
    let start = 0;

    for (const edit of edits) {
        code += source.slice(start, edit.at) + edit.text;
        start = edit.at;
    }

    return code + source.slice(start);
}

export function instrumentReact(
    source: string,
    utilities?: Utilities,
    identities?: Identity[],
): { entry: EntrySource; code: string; imports: Map<string, string> } {
    const { entry, edits, imports } = scan(source, utilities, identities);

    return { entry, code: marked(source, edits), imports };
}

export function markReactPropText(source: string, exportName?: string | Set<string>): string {
    const edits: Marker[] = [];
    const seen = new Set<number>();

    for (const name of exportName instanceof Set ? exportName : [exportName]) {
        const component = inspectReact(source, name);
        const start = component?.render?.start;

        if (! component || start == null || seen.has(start)) {
            continue;
        }

        seen.add(start);
        edits.push(...scan(source, undefined, undefined, component).edits);
    }

    return marked(
        source,
        edits.sort((first, second) => first.at - second.at),
    );
}
