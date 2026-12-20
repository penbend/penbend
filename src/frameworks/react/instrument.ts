import { simpleStyle, type StaticStyle } from '../../core/elementStyle.ts';
import { type EntrySource, type Site, type TextSource } from '../vue/nested.ts';
import { inspectReact, primitive } from './inspect.ts';
import { editableProp, type JSXSite } from './patch.ts';

import type { ClassList, Utility } from '../../core/utilities.ts';
import type { JSXAttribute, JSXElement, Node } from '@babel/types';

type Utilities = (value: string, style?: StaticStyle, container?: boolean, root?: boolean) => Utility[];
type Marker = { at: number; text: string };
type Identity = { name: string; id: string };
type Component = NonNullable<ReturnType<typeof inspectReact>>;
const containers = ['div', 'main', 'section', 'article', 'aside', 'footer', 'header', 'nav'];

function signature(text: string) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i ++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(36);
}

function attribute(attr: JSXAttribute) {
    return attr.value?.type === 'JSXExpressionContainer' ? attr.value.expression : attr.value;
}

// Keep CSS for the shared token/utility inspector and exact value ranges for JSX writes.
function styleObject(attr: JSXAttribute, jsx: JSXSite): StaticStyle | undefined {
    const object = attribute(attr);
    if (object?.type !== 'ObjectExpression') return;
    const members: NonNullable<JSXSite['style']>['members'] = {};
    let value = '';
    for (const p of object.properties) {
        if (p.type !== 'ObjectProperty' || p.computed || p.shorthand) return;
        const key =
            p.key.type === 'Identifier' ? p.key.name : p.key.type === 'StringLiteral' ? p.key.value : '';
        const item = primitive(p.value);
        if (
            ! /^(?:[a-z][a-zA-Z0-9]*|--[\w-]+)$/.test(key) ||
            (typeof item !== 'number' && typeof item !== 'string') ||
            String(item).includes(';')
        )
            return;
        const css = key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
        if (css in members) return;
        members[css] = { start: p.value.start!, end: p.value.end! };
        value += css + ': ' + item + '; ';
    }
    if (! simpleStyle(value)) return;
    jsx.style = { insert: object.properties.at(- 1)?.end ?? object.start! + 1, members };
    return { start: attr.start!, end: attr.end!, value: value.trim() };
}

function classesFor(
    attr: JSXAttribute | undefined,
    site: Site,
    utilities: Utilities,
    container: boolean,
    root: boolean,
): ClassList | undefined {
    const value = attr ? primitive(attribute(attr)) : '';
    if (typeof value !== 'string' || (! attr && ! container && ! root)) return;
    const fields = utilities(value, site.element?.style, container, root);
    if (! fields.length) return;
    return {
        value,
        fields,
        attrStart: attr?.start ?? site.insert,
        start: attr?.value?.start ?? site.insert,
        end: attr?.value?.end ?? site.insert,
        missing: ! attr,
    };
}

function label(node: JSXElement, component: Component, source: string, jsx: JSXSite): TextSource | undefined {
    const parts = node.children.filter((n) => n.type !== 'JSXText' || n.value.trim());
    if (parts.length !== 1) return;
    const part = parts[0];
    const close = node.end!;
    if (part.type === 'JSXText' && part.value.trim().length <= 2000) {
        const raw = source.slice(part.start!, part.end!);
        const start = part.start! + raw.length - raw.trimStart().length;
        const end = part.end! - raw.length + raw.trimEnd().length;
        return { kind: 'literal', start, end, close, value: part.value.trim() };
    }
    if (part.type !== 'JSXExpressionContainer') return;
    const expression = part.expression;
    const key = component.prop(expression);
    if (key && (editableProp(key) || key === 'children')) return { kind: 'prop', key };
    if (expression.type === 'StringLiteral' && expression.value.trim() && expression.value.length <= 2000) {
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

function scan(source: string, utilities?: Utilities, identities?: Identity[], direct?: Component) {
    const entry: EntrySource = { source, framework: 'react', sites: [], elements: [] };
    const imports = new Map<string, string>();
    const exports = new Map<string, string>();
    const edits: Marker[] = [];
    const component = direct ?? inspectReact(source);
    if (! component || /\$canvas(?:Node|Root)\b|data-canvas-prop\b/.test(source))
        return { entry, edits, imports };
    if (component.children) entry.slots = { default: '' };
    for (const declaration of component.body) {
        if (
            declaration.type !== 'ImportDeclaration' ||
            declaration.importKind === 'type' ||
            declaration.source.value === 'react'
        )
            continue;
        for (const spec of declaration.specifiers) {
            if (
                spec.type === 'ImportNamespaceSpecifier' ||
                (spec.type === 'ImportSpecifier' && spec.importKind === 'type')
            )
                continue;
            const name = spec.local.name;
            if (! /^[A-Z]/.test(name)) continue;
            imports.set(name, declaration.source.value);
            exports.set(
                name,
                spec.type === 'ImportDefaultSpecifier'
                    ? 'default'
                    : spec.imported.type === 'Identifier'
                      ? spec.imported.name
                      : spec.imported.value,
            );
        }
    }
    const version = signature(source);
    function siteFor(node: JSXElement, depth: number, root: boolean) {
        const opening = node.openingElement;
        if (opening.name.type !== 'JSXIdentifier') return;
        const name = opening.name.name;
        const native = /^[a-z][a-zA-Z0-9]*$/.test(name) && ! ['script', 'style', 'template'].includes(name);
        if (! native && ! imports.has(name)) return;
        const insert = opening.attributes.at(- 1)?.end ?? opening.typeParameters?.end ?? opening.name.end!;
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
        const attrs = new Map<string, JSXAttribute>();
        for (const attr of opening.attributes) {
            if (attr.type === 'JSXSpreadAttribute' && direct && native) continue;
            if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier') return;
            const key = attr.name.name;
            if (attrs.has(key) || ['children', 'dangerouslySetInnerHTML'].includes(key)) return;
            attrs.set(key, attr);
            if (! native) {
                const locked =
                    ! editableProp(key) || (!! attr.value && primitive(attribute(attr)) === undefined);
                if (! locked) {
                    const value = attr.value ? primitive(attribute(attr)) : true;
                    jsx.literals ??= {};
                    jsx.literals[key] =
                        typeof value === 'string'
                            ? 'string'
                            : typeof value === 'number'
                              ? 'number'
                              : 'boolean';
                }
                site.attrs.push({ key, raw: key, start: attr.start!, end: attr.end!, locked });
            }
        }
        const text = label(node, component!, source, jsx);
        if (native) {
            const styleAttr = attrs.get('style');
            const style = styleAttr && styleObject(styleAttr, jsx);
            if (styleAttr && ! style && ! direct) return;
            site.element = { depth, style };
            if (! ['textarea', 'option', 'title', 'pre'].includes(name)) site.element.text = text;
            const container =
                ! opening.selfClosing && [...containers, 'form', 'ul', 'ol', 'li'].includes(name);
            if (utilities)
                site.element.classes = classesFor(attrs.get('className'), site, utilities, container, root);
        } else {
            site.importName = exports.get(name);
            if (! node.children.length) site.componentEnd = node.end!;
            site.slotTemplates = opening.selfClosing
                ? {}
                : { default: node.children.length ? null : node.closingElement!.start! };
            if (text?.kind === 'literal') site.slotText = text;
        }
        return site;
    }
    // Only descend into JSX children, never arbitrary callbacks or repeated map bodies.
    // Expressions can own selectable nodes but never movable sibling ranges.
    function visit(
        node: Node,
        depth = 0,
        parent?: Site,
        index?: number,
        child = false,
        slot = false,
    ): boolean {
        if (node.type === 'JSXExpressionContainer') {
            visit(node.expression, depth, parent, undefined, false, slot);
            return (
                node.expression.type !== 'JSXEmptyExpression' &&
                primitive(node.expression) === undefined &&
                ! component!.prop(node.expression)
            );
        }
        if (node.type === 'ConditionalExpression') {
            visit(node.consequent, depth, parent, undefined, false, slot);
            visit(node.alternate, depth, parent, undefined, false, slot);
            return true;
        }
        if (node.type === 'LogicalExpression') {
            visit(node.right, depth, parent, undefined, false, slot);
            return true;
        }
        if (node.type === 'JSXFragment') {
            for (const part of node.children) visit(part, depth, parent, undefined, true, slot);
            return true;
        }
        if (node.type !== 'JSXElement') return false;
        const root = node === component!.render;
        const site = siteFor(node, depth, root);
        let suffix = '';
        if (site) {
            const group = site.element ? entry.elements : entry.sites;
            const ordinal = entry.sites.length + entry.elements.length;
            if (identities && identities[ordinal]?.name !== site.name)
                throw Error('Cannot safely match layers after this edit.');
            site.id = identities?.[ordinal].id ?? (site.element ? 'e' : 'c') + group.length + '_' + version;
            group.push(site);
            if (parent) site.selectionParent = parent.id;
            if (slot) site.slot = 'default';
            if (index !== undefined) {
                site.tree = { parent: parent?.start ?? - 1, index, end: node.end! };
                if (site.element && containers.includes(site.name) && node.closingElement)
                    site.tree.close = node.closingElement.start!;
            }
            if (! direct) {
                edits.push({
                    at: site.start,
                    text: (child ? '{' : '') + 'window.$canvasNode(' + JSON.stringify(site.id) + ', ',
                });
                suffix = (site.element ? '' : ', ' + JSON.stringify(site.name)) + ')' + (child ? '}' : '');
            } else if (root && site.element) {
                edits.push({ at: site.start, text: 'window.$canvasRoot(' });
                suffix = ')';
            }
            const text = site.element?.text;
            const outlet =
                site.element &&
                node.children.some(
                    (part) =>
                        part.type === 'JSXExpressionContainer' &&
                        component!.prop(part.expression) === 'children',
                );
            const key = outlet ? 'children' : text?.kind === 'prop' ? text.key : undefined;
            if (key) edits.push({ at: site.insert, text: ' data-canvas-prop="' + key + '"' });
        }
        let blocked = node.openingElement.attributes.some(
            (a) =>
                a.type !== 'JSXAttribute' ||
                a.name.type !== 'JSXIdentifier' ||
                ['id', 'key', 'ref'].includes(a.name.name),
        );
        let count = 0;
        const container = site?.tree?.close !== undefined;
        for (const part of node.children) {
            if (part.type === 'JSXText' && ! part.value.trim()) continue;
            if (
                visit(
                    part,
                    depth + 1,
                    site ?? parent,
                    container ? count : undefined,
                    true,
                    slot || (!! site && ! site.element),
                )
            )
                blocked = true;
            count ++;
        }
        if (site?.tree) {
            if (blocked) site.tree.duplicateBlocked = true;
            if (container) site.tree.childCount = count;
        }
        if (suffix) edits.push({ at: node.end!, text: suffix });
        return blocked;
    }
    if (component.render) visit(component.render, 0, undefined, 0);
    if (identities && identities.length !== entry.sites.length + entry.elements.length)
        throw Error('Cannot safely match layers after this edit.');
    return { entry, edits, imports };
}

function marked(source: string, edits: Marker[]) {
    let code = '';
    let start = 0;
    for (const edit of edits) {
        code += source.slice(start, edit.at) + edit.text;
        start = edit.at;
    }
    return code + source.slice(start);
}

export function instrumentReact(source: string, utilities?: Utilities, identities?: Identity[]) {
    const { entry, edits, imports } = scan(source, utilities, identities);
    return { entry, code: marked(source, edits), imports };
}

export function markReactPropText(source: string, exportName?: string | Set<string>) {
    const edits: Marker[] = [];
    const seen = new Set<number>();
    for (const name of exportName instanceof Set ? exportName : [exportName]) {
        const component = inspectReact(source, name);
        const start = component?.render?.start;
        if (! component || start == null || seen.has(start)) continue;
        seen.add(start);
        edits.push(...scan(source, undefined, undefined, component).edits);
    }
    return marked(
        source,
        edits.sort((a, b) => a.at - b.at),
    );
}
