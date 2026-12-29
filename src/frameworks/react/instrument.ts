import { simpleStyle, type StaticStyle } from '../../core/elementStyle.ts';
import { pictureFile } from '../../core/images.ts';
import { type LiteralRange, literalValue } from '../shared/literal.ts';
import { type EntrySource, type Site } from '../shared/nested.ts';
import { holdsMore } from '../shared/places.ts';
import { readsOnly } from '../shared/repetition.ts';
import { signature } from '../shared/signature.ts';
import {
    type Binding,
    type ClassExpression,
    type Instrumented,
    literalPlaces,
    nodesIn,
    readBindings,
    type TextExpression,
    textParts,
} from '../shared/textPlaces.ts';
import { addText, type SiteText, textPlace, type TextPlace } from '../shared/texts.ts';
import { primitive, reactComponents, type ReactInspection, resultOf } from './inspect.ts';
import { editableProp, type JSXSite } from './patch.ts';

import type { ClassPlace } from '../../core/utilities.ts';
import type {
    ArrowFunctionExpression,
    CallExpression,
    Expression,
    FunctionExpression,
    JSXAttribute,
    JSXElement,
    JSXEmptyExpression,
    JSXExpressionContainer,
    JSXFragment,
    Node,
    OptionalCallExpression,
} from '@babel/types';

interface Marker {
    at: number;
    // Replace the source up to this position. Other markers only insert text.
    end?: number;
    text: string;
}

interface Identity {
    name: string;
    id: string;
}

type Range = Pick<Marker, 'at' | 'end'>;

interface Layer {
    site: Site;
    // How the running preview names this layer, including the key of its row.
    address: string;
}

function isLocked(site: Site, name: string): boolean {
    return editableProp(name) && site.attrs.some((item) => item.key === name && item.locked);
}

const containers = ['div', 'main', 'section', 'article', 'aside', 'footer', 'header', 'nav'];

// A component can call this function many times, or never.
type FunctionChild = JSXExpressionContainer & {
    expression: ArrowFunctionExpression | FunctionExpression;
};

function isFunctionChild(node: Node): node is FunctionChild {
    return (
        node.type === 'JSXExpressionContainer' &&
        /^(?:Arrow)?FunctionExpression$/.test(node.expression.type)
    );
}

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

// The attribute with the fixed classes of an element, or the place for a new one.
function classPlace(
    source: string,
    currentAttribute: JSXAttribute | undefined,
    insert: number,
): ClassPlace | undefined {
    if (! currentAttribute) {
        return { start: insert, end: insert, value: '', isNew: true };
    }

    const value = attribute(currentAttribute);

    if (value?.type !== 'StringLiteral') {
        return;
    }

    return {
        start: value.start! + 1,
        end: value.end! - 1,
        value: value.value,
        isAlways: true,
        // JSX reads an entity in an attribute, but not in an expression.
        ...(value === currentAttribute.value ? {} : { quote: source[value.start!] }),
    };
}

const nativeTag = /^(?!(?:script|style|template)$)[a-z][a-zA-Z0-9]*$/;

// A name such as `Tag` in `const Tag = isLink ? Link : 'button'` can be an element of the page.
function holdsTag(name: string, at: number, bindings: Binding[]): boolean {
    function isTag(node: Node | null | undefined): boolean {
        switch (node?.type) {
            case 'StringLiteral':
                return nativeTag.test(node.value);
            case 'ConditionalExpression':
                return isTag(node.consequent) || isTag(node.alternate);
            case 'LogicalExpression':
                return isTag(node.left) || isTag(node.right);
            case 'TSAsExpression':
            case 'TSSatisfiesExpression':
                return isTag(node.expression);
            default:
                return false;
        }
    }

    const [binding] = bindings
        .filter((item) => item.name === name && item.start <= at && at <= item.end)
        .sort((first, second) => second.start - first.start);

    return isTag(binding?.node);
}

// JSX removes the line breaks around a text and joins its lines with one space.
function jsxText(value: string): string {
    const lines = value.split(/\r\n|\n|\r/);

    return lines
        .map((line, index) => {
            const start = index ? line.trimStart() : line;

            return index < lines.length - 1 ? start.trimEnd() : start;
        })
        .filter(Boolean)
        .join(' ');
}

const textAttributes = new Set(['placeholder', 'title', 'alt', 'aria-label', 'label']);

// React Compiler may cache the entire return expression. Read the draft once
// at the top of the entry component and pass it to every editable JSX site.
// Keeping each element's type intact matters for libraries that inspect children.
function subscribeToDraft({ name, fn }: ReactInspection, draft: string, edits: Marker[]): void {
    if (
        fn?.type !== 'FunctionDeclaration' &&
        fn?.type !== 'FunctionExpression' &&
        fn?.type !== 'ArrowFunctionExpression'
    ) {
        return;
    }

    const read = `const ${draft} = window.useCanvasDraft(${JSON.stringify(name)});`;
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

type Scan = Omit<Instrumented, 'code'> & { edits: Marker[] };

type Call = CallExpression | OptionalCallExpression;

function isCall(node: Node): node is Call {
    return node.type === 'CallExpression' || node.type === 'OptionalCallExpression';
}

function scan(
    source: string,
    // Only a project with Tailwind has classes that the design can change.
    hasUtilities = false,
    identities?: Identity[],
    // Another file uses these components, so their layers only get a mark.
    direct = false,
): Scan {
    const entry: EntrySource = { source, framework: 'react', sites: [], elements: [] };
    const imports = new Map<string, string>();
    const exports = new Map<string, string>();
    const pictures = new Map<string, string>();
    const edits: Marker[] = [];
    const expressions: TextExpression[] = [];
    const classes: ClassExpression[] = [];
    const components = reactComponents(source);
    const [main] = components;
    const names = main ? readBindings(main.body) : [];
    const bindings = direct ? [] : names;
    const result = { entry, edits, imports, expressions, classes, bindings };

    if (! main || /\$canvas(?:Node|Use)\b|data-canvas-prop\b/.test(source)) {
        return result;
    }

    let draft = '__penbendDraft';

    if (source.includes(draft)) {
        const names = new Set(source.match(/__penbendDraft\d*/g));

        for (let index = 1; names.has(draft); index++) {
            draft = '__penbendDraft' + index;
        }
    }

    const inputs = components.map(
        ({ name, children }) =>
            [name, children ? { slots: { default: '' }, needsText: true } : {}] as const,
    );
    Object.assign(entry, inputs[0][1]);

    if (inputs.length > 1) {
        entry.components = Object.fromEntries(inputs.slice(1));
    }

    // The component that holds the layers that the scan reads.
    let component = main;

    for (const declaration of main.body) {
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

            if (
                spec.type === 'ImportDefaultSpecifier' &&
                pictureFile.test(declaration.source.value)
            ) {
                pictures.set(name, declaration.source.value);
            }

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
    // The page reads the root and the text of these elements, but they are not layers.
    const unlisted = new Set<Site>();

    function siteFor(node: JSXElement, depth: number): Site | undefined {
        const opening = node.openingElement;

        if (opening.name.type !== 'JSXIdentifier') {
            return;
        }

        const name = opening.name.name;
        const native =
            nativeTag.test(name) || (! imports.has(name) && holdsTag(name, node.start!, names));

        if (! native && ! imports.has(name)) {
            return;
        }

        const spread = opening.attributes.findIndex(({ type }) => type === 'JSXSpreadAttribute');
        const hasSpread = native && spread >= 0;
        // The user of the component can still replace a style or class before the spread.
        const last = opening.attributes.at(hasSpread ? spread - 1 : -1);
        const insert =
            (hasSpread && ! spread ? undefined : last?.end) ??
            opening.typeParameters?.end ??
            opening.name.end!;
        const jsx: JSXSite = { openingEnd: opening.end! };
        const site: Site = {
            id: '',
            name,
            start: node.start!,
            end: node.end!,
            insert,
            line: node.loc!.start.line,
            attrs: [],
            jsx,
        };
        const currentAttributes = new Map<string, JSXAttribute>();

        for (const currentAttribute of opening.attributes) {
            if (currentAttribute.type === 'JSXSpreadAttribute') {
                site.spread = true;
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

        if (native) {
            const styleAttr = currentAttributes.get('style');
            const style = styleAttr && styleObject(styleAttr, jsx);

            if (styleAttr && ! style) {
                if (! direct) {
                    return;
                }

                unlisted.add(site);
            }

            site.element = { depth, style };
            const src = name === 'img' ? currentAttributes.get('src') : undefined;

            let address: string | undefined;

            if (src?.value?.type === 'StringLiteral') {
                address = src.value.value;
            } else if (
                src?.value?.type === 'JSXExpressionContainer' &&
                src.value.expression.type === 'Identifier'
            ) {
                address = pictures.get(src.value.expression.name);
            }

            if (src && address !== undefined) {
                site.element.image = { start: src.start!, end: src.end!, address };
            }

            const alt = currentAttributes.get('alt');

            if (name === 'img' && ! site.spread && (! alt || alt.value?.type === 'StringLiteral')) {
                site.element.alt = {
                    start: alt?.start ?? site.insert,
                    end: alt?.end ?? site.insert,
                    value: alt?.value?.type === 'StringLiteral' ? alt.value.value : undefined,
                };
            }

            const classAttr = currentAttributes.get('className');

            if (hasUtilities && (! classAttr || classAttr.value)) {
                const place = classPlace(source, classAttr, insert);
                const list = {
                    places: place ? [place] : [],
                    ...(! place || hasSpread ? { isDynamic: true } : {}),
                };
                site.element.classes = list;

                if (! place) {
                    classes.push({ list, node: attribute(classAttr!)! });
                }
            }
        } else {
            site.importName = exports.get(name);

            if (! node.children.length && ! site.spread) {
                site.componentEnd = node.end!;
            }

            site.slotTemplates = opening.selfClosing
                ? {}
                : { default: node.children.length ? null : node.closingElement!.start! };
        }

        return site;
    }

    const layers = new Set<number>();

    // Wrap one part of a text, so the canvas can read it and show its draft.
    // A function in the component can use the name of a prop for a value of its own.
    function propOf(node: Node): string | undefined {
        const { fn, owner, prop } = component;
        const name = node.type === 'Identifier' ? node.name : owner;
        const from = fn && 'body' in fn ? (fn.body as Node).start! : 0;
        const isOther = names.some(
            (binding) =>
                binding.name === name &&
                binding.start > from &&
                binding.start <= node.start! &&
                node.end! <= binding.end,
        );

        return isOther ? undefined : prop(node);
    }

    function wrapText(
        { site, address }: Layer,
        prefix: string,
        text: Omit<SiteText, 'key'>,
    ): { text: SiteText; open: string; close: string } {
        const added = addText(site, prefix, text);

        return {
            text: added,
            open: `window.$canvasText(${address}, '${added.key}', `,
            close: direct ? ')' : ', ' + draft + ')',
        };
    }

    function addFixed(
        layer: Layer,
        prefix: string,
        value: string,
        place: TextPlace,
        range: Range,
    ): void {
        const { start, end } = place;
        const { open, close } = wrapText(layer, prefix, { start, end, places: [place] });
        edits.push({ ...range, text: '{' + open + JSON.stringify(value) + close + '}' });
    }

    function addExpression(layer: Layer, prefix: string, node: Expression): void {
        for (const part of textParts(node)) {
            const fixed = part.type === 'TemplateElement' && (part.value.cooked ?? '');

            if (fixed !== false && ! fixed.trim()) {
                continue;
            }

            const start = part.start!;
            const end = part.end!;
            const key = propOf(part);
            const prop = key && (editableProp(key) || key === 'children') ? key : undefined;
            const places = literalPlaces(part, { code: source });
            const { text, open, close } = wrapText(layer, prefix, { start, end, prop, places });

            if (! prop && ! places.length) {
                expressions.push({ text, node: part });
            }

            if (fixed) {
                const call = '${' + open + JSON.stringify(fixed) + close + '}';
                edits.push({ at: start, end, text: call });
            } else {
                edits.push({ at: start, text: open }, { at: end, text: close });
            }
        }
    }

    // Elements that are not layers themselves, for example a row without a key.
    function otherElements(node: Node): (JSXElement | JSXFragment)[] {
        if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
            return layers.has(node.start!) ? [] : [node];
        }

        return nodesIn(node).flatMap(otherElements);
    }

    // A call with elements inside makes a list of rows. It is not a text.
    function isList(node: Node): boolean {
        function hasElement(child: Node): boolean {
            return /^JSX/.test(child.type) || nodesIn(child).some(hasElement);
        }

        return isCall(node) && hasElement(node);
    }

    // A text belongs to the nearest layer around it.
    function readTexts(node: JSXElement | JSXFragment, layer: Layer): void {
        for (const child of node.children) {
            const value = child.type === 'JSXText' ? jsxText(child.value) : '';

            if (value.trim()) {
                const place = textPlace(source, child.start!, child.end!, value);
                addFixed(layer, '$text', value, place, { at: child.start!, end: child.end! });
            }

            for (const element of otherElements(child)) {
                readTexts(element, layer);
            }

            if (
                child.type === 'JSXExpressionContainer' &&
                ! /^JSX/.test(child.expression.type) &&
                ! isList(child.expression)
            ) {
                addExpression(layer, '$text', child.expression as Expression);
            }
        }
    }

    function readAttributes(node: JSXElement, layer: Layer): void {
        const { site } = layer;

        for (const item of node.openingElement.attributes) {
            if (item.type !== 'JSXAttribute' || item.name.type !== 'JSXIdentifier') {
                continue;
            }

            const name = item.name.name;
            const value = attribute(item);
            const shows = site.element ? textAttributes.has(name) : isLocked(site, name);

            if (! value || ! shows || /^JSX/.test(value.type)) {
                continue;
            }

            if (item.value !== value) {
                addExpression(layer, '$attr-' + name, value as Expression);
            } else if (
                value.type === 'StringLiteral' &&
                value.value.trim() &&
                ! (site.element?.alt && name === 'alt')
            ) {
                const { start, end } = value;
                const place = textPlace(source, start! + 1, end! - 1, value.value);
                addFixed(layer, '$attr-' + name, value.value, place, { at: start!, end: end! });
            }
        }
    }

    const counts = { e: 0, c: 0, row: 0, spread: 0, added: 0, part: 0, given: 0 };
    // The scan is in a function that a component calls, maybe more than once.
    let isGiven = false;

    // Only follow keyed JSX returned directly by a map callback.
    function mappedRow(
        { callee, arguments: [callback] }: Call,
        depth: number,
        parent: Site | undefined,
        slot: boolean,
    ): void {
        if (
            (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') ||
            callee.computed ||
            callee.property.type !== 'Identifier' ||
            callee.property.name !== 'map' ||
            callback?.type !== 'ArrowFunctionExpression'
        ) {
            return;
        }

        const row = resultOf(callback);

        if (row?.type !== 'JSXElement') {
            return;
        }

        const key = row.openingElement.attributes.find(
            (prop) => prop.type === 'JSXAttribute' && prop.name.name === 'key',
        );
        const expression = key?.type === 'JSXAttribute' ? attribute(key) : undefined;

        if (expression && readsOnly(expression)) {
            const loop = source.slice(expression.start!, expression.end!);
            visit(row, depth, parent, undefined, false, slot, loop);
        }
    }

    // Expressions can own selectable nodes but never movable sibling ranges.
    // The component decides where these contents go, so they keep their place in the code. Their ids
    // have a count of their own.
    function visitGiven(
        node: Node,
        depth: number,
        parent: Site | undefined,
        slot: boolean,
        loop?: string,
    ): void {
        const outer = isGiven;
        isGiven = true;
        visit(node, depth, parent, undefined, false, slot, loop);
        isGiven = outer;
    }

    function visit(
        node: Node,
        depth = 0,
        parent?: Site,
        index?: number,
        child = false,
        slot = false,
        loop?: string,
        // The place next to this node, when it stands in the markup itself.
        beside?: { parent: number; index: number; open: boolean },
    ): boolean {
        if (isCall(node) && ! loop) {
            mappedRow(node, depth, parent, slot);

            return true;
        }

        if (isFunctionChild(node)) {
            const result = resultOf(node.expression);

            if (result) {
                visitGiven(result, depth, parent, slot, loop);
            }

            return true;
        }

        if (node.type === 'JSXExpressionContainer') {
            visit(node.expression, depth, parent, undefined, false, slot, loop);

            return (
                node.expression.type !== 'JSXEmptyExpression' &&
                primitive(node.expression) === undefined &&
                ! propOf(node.expression)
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
            for (const [order, part] of node.children.entries()) {
                visit(part, depth, parent, undefined, true, slot, loop, {
                    parent: node.start!,
                    index: order,
                    open: ! beside || beside.open,
                });
            }

            return true;
        }

        if (node.type !== 'JSXElement') {
            return false;
        }

        const site = siteFor(node, depth);
        let suffix = '';
        let address = '';

        if (site) {
            const group = site.element ? entry.elements : entry.sites;
            const ordinal = entry.sites.length + entry.elements.length;

            if (identities && identities[ordinal]?.name !== site.name) {
                throw new Error('Cannot safely match layers after this edit.');
            }

            let prefix: keyof typeof counts = site.element ? 'e' : 'c';

            if (component !== main) {
                site.part = component.name;
            }

            if (isGiven) {
                prefix = 'given';
            } else if (component !== main) {
                prefix = 'part';
            } else if (loop) {
                prefix = 'row';
            } else if (site.element && (site.spread || ! nativeTag.test(site.name))) {
                // These tags were not layers before. A counter of their own keeps the other ids.
                prefix = 'added';
            } else if (site.spread) {
                prefix = 'spread';
            }

            site.id = identities?.[ordinal].id ?? prefix + counts[prefix]++ + '_' + version;

            if (loop) {
                site.repeated = true;
            }

            const listed = ! unlisted.has(site);

            if (listed) {
                group.push(site);
            }

            if (parent) {
                site.selectionParent = parent.id;
            }

            if (slot) {
                site.slot = 'default';
            }

            const elements = node.children.filter(({ type }) => type === 'JSXElement');
            const holds = site.element
                ? holdsMore(site.name, elements.length > 0)
                : elements.length > 0 && ! node.children.some(isFunctionChild);
            site.place = {
                parent: beside?.parent ?? parent?.start ?? -1,
                index: beside?.index ?? 0,
                ...(beside?.open ? { before: true, after: true } : {}),
                ...(holds && node.closingElement ? { close: node.closingElement.start! } : {}),
            };

            if (index !== undefined) {
                site.tree = { parent: parent?.start ?? -1, index, end: node.end! };

                if (site.element && containers.includes(site.name) && node.closingElement) {
                    site.tree.close = node.closingElement.start!;
                }
            }

            const id = direct ? version + ':' + (listed ? ordinal : 's' + site.start) : site.id;
            address = loop ? `window.$canvasItem('${id}', ${loop})` : `'${id}'`;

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
                    (loop ? ', ' + loop : '') +
                    ')' +
                    (child ? '}' : '');
            } else if (! site.element) {
                edits.push({
                    at: site.start,
                    text: (child ? '{' : '') + `window.$canvasUse(${address}, `,
                });
                suffix = ', ' + JSON.stringify(site.name) + ')' + (child ? '}' : '');
            } else if (listed) {
                edits.push({ at: site.insert, text: ` data-canvas-scope={${address}}` });
            }

            layers.add(site.start);
        }

        let blocked = node.openingElement.attributes.some(
            (attribute) =>
                attribute.type !== 'JSXAttribute' ||
                attribute.name.type !== 'JSXIdentifier' ||
                ['id', 'key', 'ref'].includes(attribute.name.name),
        );
        let count = 0;
        const container = site?.tree?.close !== undefined;
        const tag = node.openingElement.name;
        const isNative = tag.type === 'JSXIdentifier' && /^[a-z]/.test(tag.name);
        const open =
            ! isNative ||
            holdsMore(
                tag.name,
                node.children.some(({ type }) => type === 'JSXElement'),
            );

        // A component can take an element as a property, such as the button that opens a drawer.
        for (const item of node.openingElement.attributes) {
            if (
                item.type === 'JSXAttribute' &&
                item.value?.type === 'JSXExpressionContainer' &&
                /^(JSX(Element|Fragment)|ConditionalExpression|LogicalExpression)$/.test(
                    item.value.expression.type,
                )
            ) {
                visitGiven(item.value.expression, depth + 1, site ?? parent, true, loop);
            }
        }

        for (const part of node.children) {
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
                    { parent: site?.start ?? node.start!, index: count, open },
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

        if (site) {
            // Close each text after the layers inside it.
            readAttributes(node, { site, address });
            readTexts(node, { site, address });
            const props = site.texts?.flatMap((text) => text.prop ?? []);

            if (site.element && props?.length) {
                const marker = ' data-canvas-prop="' + props.join(' ') + '"';
                edits.push({ at: site.insert, text: marker });
            }
        }

        if (suffix) {
            edits.push({ at: node.end!, text: suffix });
        }

        return blocked;
    }

    const drawn = components
        .filter(({ render }) => render)
        .sort((first, second) => first.render!.start! - second.render!.start!);

    for (component of drawn) {
        const { render } = component;
        const start = edits.length;
        visit(render!, 0, undefined, 0);
        const own = edits.splice(start);

        if (! direct && own.length) {
            subscribeToDraft(component, draft, own);
        }

        edits.push(...own);
    }

    if (identities && identities.length !== entry.sites.length + entry.elements.length) {
        throw new Error('Cannot safely match layers after this edit.');
    }

    return result;
}

function marked(source: string, edits: Marker[]): string {
    let code = '';
    let start = 0;

    for (const edit of edits.sort((first, second) => first.at - second.at)) {
        code += source.slice(start, edit.at) + edit.text;
        start = edit.end ?? edit.at;
    }

    return code + source.slice(start);
}

export function instrumentReact(
    source: string,
    hasUtilities = false,
    identities?: Identity[],
): Instrumented {
    const { edits, ...result } = scan(source, hasUtilities, identities);

    return { ...result, code: marked(source, edits) };
}

export function markReactPropText(source: string): string {
    return marked(source, scan(source, false, undefined, true).edits);
}
