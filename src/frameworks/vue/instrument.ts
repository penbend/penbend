import { babelParse, compileScript, parse } from '@vue/compiler-sfc';

import { simpleStyle, type StaticStyle } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { type LiteralRange, literalValue } from '../shared/literal.ts';
import { itemProperty, repetition, type Repetition } from '../shared/repetition.ts';
import { type EntrySource, type Site, targets } from './nested.ts';
import { slotOutlets } from './slotOutlets.ts';

import type { ClassList, Utility } from '../../core/utilities.ts';
import type { ElementNode, TemplateChildNode } from '@vue/compiler-dom';

function keyedLoop(node: ElementNode, expression: string): Repetition | undefined {
    const item = expression.match(
        /^\s*([a-zA-Z_$][\w$]*)\s+(?:in|of)\s+[a-zA-Z_$][\w$.]*\s*$/,
    )?.[1];
    const key = node.props.find(
        (prop) =>
            prop.type === 7 &&
            prop.name === 'bind' &&
            prop.arg?.type === 4 &&
            prop.arg.content === 'key',
    );

    if (item && key?.type === 7 && key.exp?.type === 4) {
        return repetition(item, key.exp.content.trim());
    }
}

function signature(text: string): string {
    let hash = 2166136261;

    for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
    }

    return (hash >>> 0).toString(36);
}

function camel(value: string): string {
    return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

// A polymorphic control can still be styled when both branches render native
// elements. Arbitrary component expressions may own refs or forward styles to another element.
export function nativeSwitch(node: ElementNode): boolean {
    if (node.tag !== 'component') {
        return false;
    }

    const binding = node.props.find(
        (prop) =>
            prop.type === 7 &&
            prop.name === 'bind' &&
            prop.arg?.type === 4 &&
            prop.arg.isStatic &&
            prop.arg.content === 'is',
    );

    if (binding?.type !== 7 || binding.exp?.type !== 4) {
        return false;
    }

    try {
        const statement = babelParse(binding.exp.content).program.body[0];

        if (
            statement?.type !== 'ExpressionStatement' ||
            statement.expression.type !== 'ConditionalExpression'
        ) {
            return false;
        }

        const { consequent, alternate } = statement.expression;

        return [consequent, alternate].every(
            (branch) =>
                branch.type === 'StringLiteral' &&
                ['button', 'a', 'div', 'span'].includes(branch.value),
        );
    } catch {
        return false;
    }
}

export function instrumentEntry(
    source: string,
    utilities?: (
        value: string,
        style?: StaticStyle,
        container?: boolean,
        root?: boolean,
    ) => Utility[],
    identities?: { name: string; id: string }[],
    resolved?: ReadonlyMap<string, string>,
): { entry: EntrySource; code: string; imports: Map<string, string> } {
    const entry: EntrySource = { source, sites: [], elements: [] };
    const imports = new Map(resolved);
    const { descriptor } = parse(source);
    const template = descriptor.template;
    const script = descriptor.scriptSetup;

    if (! template?.ast || template.lang || /\$canvas(?:Ref|Props|Class|Slot)/.test(source)) {
        return { entry, code: source, imports };
    }

    const slots = slotOutlets(template.ast.children);

    if (Object.keys(slots).length) {
        entry.slots = slots;
    }

    let ast;

    try {
        ast = babelParse(script?.content ?? '', {
            sourceType: 'module',
            plugins:
                script?.lang === 'ts'
                    ? ['typescript', 'decorators-legacy']
                    : ['typescript', 'jsx', 'decorators-legacy'],
        });
    } catch {
        // Nonstandard script syntax can still be handled by the project's Vite plugins.
        return { entry, code: source, imports };
    }

    for (const stmt of ast.program.body) {
        if (
            stmt.type !== 'ImportDeclaration' ||
            stmt.importKind === 'type' ||
            ! stmt.source.value.endsWith('.vue')
        ) {
            continue;
        }

        for (const spec of stmt.specifiers) {
            if (spec.type === 'ImportDefaultSpecifier') {
                imports.set(spec.local.name, stmt.source.value);
            }
        }
    }

    const version = signature(template.content + (script?.content ?? ''));
    // Let Vue distinguish a prop from a similarly named setup variable.
    let bindings: ReturnType<typeof compileScript>['bindings'];

    if (script && template.content.includes('{{')) {
        try {
            bindings = compileScript(descriptor, { id: 'canvas-text' }).bindings;
        } catch {
            /* Unknown bindings stay read-only. */
        }
    }

    const propObjects = new Set(['$props']);

    for (const stmt of ast.program.body) {
        if (stmt.type !== 'VariableDeclaration' || stmt.kind !== 'const') {
            continue;
        }

        for (const decl of stmt.declarations) {
            if (decl.id.type !== 'Identifier' || decl.init?.type !== 'CallExpression') {
                continue;
            }

            let call = decl.init;

            if (
                call.callee.type === 'Identifier' &&
                call.callee.name === 'withDefaults' &&
                call.arguments[0]?.type === 'CallExpression'
            ) {
                call = call.arguments[0];
            }

            if (call.callee.type === 'Identifier' && call.callee.name === 'defineProps') {
                propObjects.add(decl.id.name);
            }
        }
    }

    function textSource(
        node: ElementNode,
        slotContent = false,
    ): NonNullable<Site['element']>['text'] {
        if (
            ['textarea', 'option', 'title', 'pre'].includes(node.tag) ||
            node.props.some(
                (attribute) =>
                    attribute.type === 7 &&
                    (['text', 'html', 'model'].includes(attribute.name) ||
                        (attribute.name === 'bind' &&
                            attribute.arg?.type === 4 &&
                            ['textContent', 'innerHTML', 'text-content', 'inner-html'].includes(
                                attribute.arg.content,
                            ))),
            )
        ) {
            return;
        }

        const parts = node.children.filter(
            (child) => child.type === 5 || (child.type === 2 && child.content.trim()),
        );

        if (parts.length !== 1) {
            return;
        }

        const part = parts[0];

        if (
            part.type === 2 &&
            (slotContent || node.children.length === 1) &&
            part.content.trim().length <= 2000
        ) {
            const raw = part.loc.source;
            const start = part.loc.start.offset + raw.length - raw.trimStart().length;
            const end = part.loc.end.offset - raw.length + raw.trimEnd().length;

            return {
                kind: 'literal',
                start,
                end,
                value: part.content.trim(),
                close: node.loc.end.offset,
            };
        }

        if (part.type !== 5 || part.content.type !== 4 || ! bindings) {
            return;
        }

        const match = /^(?:([\w$]+)\.)?([a-zA-Z][\w]*)$/.exec(part.content.content.trim());

        if (! match) {
            return;
        }

        const [, owner, name] = match;

        if (owner && ! propObjects.has(owner)) {
            return;
        }

        const key =
            ! owner && bindings[name] === 'props-aliased' ? bindings.__propsAliases?.[name] : name;

        if (key && bindings[key] === 'props' && ! (key in Object.prototype)) {
            return { kind: 'prop', key };
        }
    }

    // Slot content belongs to this file but is projected by another component.
    // Separate counters preserve existing IDs outside slots on reconnect.
    const counts = { loop: 0, e: 0, c: 0, se: 0, sc: 0, re: 0, rc: 0, imported: 0 };
    const existingRefs = new Set<number>();

    function nextId(key: keyof typeof counts): string {
        return key + counts[key]++ + '_' + version;
    }

    const roots = template.ast.children.filter((node) => node.type === 1);

    const loops = new Map<number, Repetition>();
    const labelsByStart = new Map<number, { start: number; end: number; value: string }>();

    function visit(
        nodes: TemplateChildNode[],
        depth = 0,
        slot?: string,
        inherited?: Repetition,
    ): void {
        for (const node of nodes) {
            if (node.type !== 1) {
                continue;
            }

            // The Vue parser removes v-pre from the attribute list.
            if (/^<(?:[^>"']|"[^"]*"|'[^']*')*?\sv-pre(?=[\s/>])/.test(node.loc.source)) {
                continue;
            }

            if (
                node.props.some(
                    (attribute) =>
                        attribute.type === 7 && ['once', 'memo'].includes(attribute.name),
                )
            ) {
                continue;
            }

            const directive = node.props.find((prop) => prop.type === 7 && prop.name === 'for');
            let loop = inherited;

            if (directive?.type === 7) {
                loop = keyedLoop(node, directive.exp?.loc.source ?? '');

                if (inherited || ! loop) {
                    continue;
                }
            }

            if (loop) {
                const offset = node.loc.start.offset;
                loops.set(offset, loop);
                const labels = node.children.filter((child) => child.type === 5);
                const label = labels[0];

                if (labels.length === 1 && label?.type === 5) {
                    const value = label.content.loc.source.trim();

                    if (itemProperty(loop.item, value)) {
                        labelsByStart.set(offset, {
                            start: label.content.loc.start.offset,
                            end: label.content.loc.end.offset,
                            value,
                        });
                    }
                }
            }

            // Vite previews can observe the vnode without taking over a static template ref.
            const hasRef =
                resolved && node.props.some((prop) => prop.type === 6 && prop.name === 'ref');

            if (hasRef) {
                existingRefs.add(node.loc.start.offset);
            }

            if (loop && hasRef) {
                continue;
            }

            const tag = camel(node.tag);
            const name = tag[0].toUpperCase() + tag.slice(1);
            // A scoped slot belongs to its provider. Style only the outer invocation,
            // and only if the preview confirms that attributes reach its root.
            const scoped = node.props.some(
                (attribute) => attribute.type === 7 && attribute.name === 'slot',
            );
            const wrapper =
                scoped &&
                roots.length === 1 &&
                roots[0] === node &&
                node.tagType === 1 &&
                imports.has(name);

            if (scoped && ! wrapper) {
                continue;
            }

            if (! wrapper && node.tagType === 1 && imports.has(name)) {
                const start = node.loc.start.offset;
                const insert = node.props.at(-1)?.loc.end.offset ?? start + node.tag.length + 1;
                const site: Site = {
                    name,
                    id: '',
                    line: node.loc.start.line,
                    start,
                    insert,
                    attrs: [],
                };

                // A component tag can be changed without moving it through a
                // conditional. Leave invocations with slot content alone.
                if (! node.children.length) {
                    site.componentEnd = node.loc.end.offset;
                }

                let skip = false;

                for (const currentAttribute of node.props) {
                    if (currentAttribute.type === 7) {
                        if (currentAttribute.name === 'model') {
                            skip = true;
                            break;
                        }

                        if (currentAttribute.name !== 'bind') {
                            continue;
                        }

                        if (currentAttribute.arg?.type !== 4 || ! currentAttribute.arg.isStatic) {
                            skip = true;
                            break;
                        }
                    }

                    const raw =
                        currentAttribute.type === 6
                            ? currentAttribute.name
                            : currentAttribute.arg!.loc.source;
                    const key = camel(raw);

                    if (key === 'ref' && hasRef && currentAttribute.type === 6) {
                        continue;
                    }

                    if (key === 'ref' || key === 'refFor' || key === 'refKey') {
                        skip = true;
                        break;
                    }

                    const value =
                        currentAttribute.type === 7 && currentAttribute.exp?.type === 4
                            ? currentAttribute.exp.content.trim()
                            : '';
                    let literal;
                    let ranges: LiteralRange[] | undefined;

                    if (
                        /^[{[]/.test(value) &&
                        currentAttribute.type === 7 &&
                        ! currentAttribute.modifiers.length
                    ) {
                        try {
                            const expression = babelParse('(' + value + ')').program.body[0];

                            if (expression?.type === 'ExpressionStatement') {
                                const offset = currentAttribute.loc.source.indexOf(value);
                                const positions: LiteralRange[] = [];
                                literal = literalValue(expression.expression, positions);

                                if (offset >= 0) {
                                    // The parser sees an extra opening parenthesis.
                                    const start = currentAttribute.loc.start.offset + offset - 1;
                                    ranges = positions.map((range) => ({
                                        path: range.path,
                                        start: start + range.start,
                                        end: start + range.end,
                                    }));
                                }
                            }
                        } catch {
                            // A dynamic binding remains controlled by the component.
                        }
                    }

                    const locked =
                        literal === undefined &&
                        currentAttribute.type === 7 &&
                        (!! currentAttribute.modifiers.length ||
                            ! /^(?:true|false|-?\d+(?:\.\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")$/.test(
                                value,
                            ));
                    site.attrs.push({
                        key,
                        raw,
                        ...(typeof literal === 'object' ? { literal, ranges } : {}),
                        locked,
                        start: currentAttribute.loc.start.offset,
                        end: currentAttribute.loc.end.offset,
                    });
                }

                if (! skip) {
                    if (loop) {
                        site.id = nextId('loop');
                    } else if (hasRef) {
                        site.id = nextId('rc');
                    } else if (resolved?.has(name)) {
                        site.id = nextId('imported');
                    } else {
                        site.id = nextId(slot ? 'sc' : 'c');
                    }

                    if (slot) {
                        site.slot = slot;
                    }

                    // Only append a missing named template when every existing
                    // child is an ordinary static slot. Preserve scoped content.
                    const slots: Record<string, number | null> = {};
                    let staticSlots = true;

                    for (const child of node.children) {
                        if (child.type === 2 && ! child.content.trim()) {
                            continue;
                        }

                        if (
                            child.type !== 1 ||
                            child.tag !== 'template' ||
                            child.props.length !== 1
                        ) {
                            staticSlots = false;
                            break;
                        }

                        const arg = child.props[0];

                        if (
                            arg.type !== 7 ||
                            arg.name !== 'slot' ||
                            arg.exp ||
                            arg.arg?.type !== 4 ||
                            ! arg.arg.isStatic ||
                            arg.arg.content in slots
                        ) {
                            staticSlots = false;
                            break;
                        }

                        slots[arg.arg.content] =
                            ! child.isSelfClosing && ! child.children.length
                                ? source.lastIndexOf('</', child.loc.end.offset - 1)
                                : null;
                    }

                    if (staticSlots) {
                        site.slotTemplates = slots;
                    }

                    const text = textSource(node, true);

                    if (text?.kind === 'literal') {
                        site.slotText = text;
                    }

                    for (const child of node.children) {
                        if (
                            child.type !== 1 ||
                            child.tag !== 'template' ||
                            child.props.length !== 1
                        ) {
                            continue;
                        }

                        const directive = child.props[0];

                        if (
                            directive.type !== 7 ||
                            directive.name !== 'slot' ||
                            directive.exp ||
                            directive.arg?.type !== 4 ||
                            ! directive.arg.isStatic
                        ) {
                            continue;
                        }

                        const key = directive.arg.content;

                        if (! /^[a-zA-Z][\w-]{0,80}$/.test(key) || key in Object.prototype) {
                            continue;
                        }

                        const label = textSource(child, true);

                        if (label?.kind !== 'literal') {
                            continue;
                        }

                        if (key === 'default') {
                            site.slotText = label;
                        } else {
                            (site.namedTexts ??= {})[key] = label;
                        }
                    }

                    entry.sites.push(site);
                }

                for (const child of node.children) {
                    if (child.type !== 1) {
                        continue;
                    }

                    const directive = child.props.find(
                        (attribute) => attribute.type === 7 && attribute.name === 'slot',
                    );

                    if (! directive) {
                        visit([child], depth + 1, 'default', loop);
                    } else if (
                        child.tag === 'template' &&
                        child.props.length === 1 &&
                        directive.type === 7 &&
                        ! directive.exp &&
                        (! directive.arg || (directive.arg.type === 4 && directive.arg.isStatic))
                    ) {
                        visit(child.children, depth + 1, directive.arg?.content || 'default', loop);
                    }
                }

                continue;
            }

            if (
                wrapper ||
                ((node.tagType === 0 || nativeSwitch(node)) &&
                    node.ns === 0 &&
                    /^[a-z][a-z0-9]*$/.test(node.tag) &&
                    ! ['script', 'style', 'template'].includes(node.tag))
            ) {
                let skip = false;
                let style: StaticStyle | undefined;

                for (const p of node.props) {
                    if (p.type === 6) {
                        if (p.name === 'ref' && (! hasRef || wrapper)) {
                            skip = true;
                        }

                        if (p.name === 'style') {
                            const value = p.value?.content;

                            if (! value || ! simpleStyle(value)) {
                                skip = true;
                            } else {
                                style = { start: p.loc.start.offset, end: p.loc.end.offset, value };
                            }
                        }
                    } else if (
                        p.name === 'bind' &&
                        (p.arg?.type !== 4 ||
                            ! p.arg.isStatic ||
                            ['ref', 'style'].includes(p.arg.content))
                    ) {
                        skip = true;
                    } else if (p.name === 'pre') {
                        skip = true;
                    }
                }

                if (! skip) {
                    let classes: ClassList | undefined;
                    const attr = node.props.find(
                        (attribute) => attribute.type === 6 && attribute.name === 'class',
                    );
                    const dynamic = node.props.some(
                        (attribute) =>
                            attribute.type === 7 &&
                            attribute.name === 'bind' &&
                            attribute.arg?.type === 4 &&
                            attribute.arg.content === 'class',
                    );
                    const start = node.loc.start.offset;
                    const insert = node.props.at(-1)?.loc.end.offset ?? start + node.tag.length + 1;
                    const container =
                        wrapper ||
                        (! node.isSelfClosing &&
                            [
                                'div',
                                'main',
                                'section',
                                'article',
                                'aside',
                                'footer',
                                'header',
                                'nav',
                                'form',
                                'ul',
                                'ol',
                                'li',
                            ].includes(node.tag));
                    const root = roots.length === 1 && roots[0] === node;

                    if (utilities && ! dynamic && ! attr && (container || root)) {
                        const fields = utilities('', style, container, root);

                        if (fields.length) {
                            classes = {
                                value: '',
                                attrStart: insert,
                                start: insert,
                                end: insert,
                                fields,
                                missing: true,
                            };
                        }
                    } else if (utilities && ! dynamic && attr?.type === 6 && attr.value) {
                        const { loc } = attr.value;
                        const value = loc.source.slice(1, -1);

                        if (/^["']/.test(loc.source) && ! value.includes('&')) {
                            const fields = utilities(value, style, container, root);

                            if (fields.length) {
                                classes = {
                                    value,
                                    attrStart: attr.loc.start.offset,
                                    start: loc.start.offset + 1,
                                    end: loc.end.offset - 1,
                                    fields,
                                };
                            }
                        }
                    }

                    let id: string;

                    if (loop) {
                        id = nextId('loop');
                    } else if (hasRef) {
                        id = nextId('re');
                    } else {
                        id = nextId(slot ? 'se' : 'e');
                    }

                    entry.elements.push({
                        name: node.tag,
                        id,
                        ...(slot ? { slot } : {}),
                        line: node.loc.start.line,
                        start,
                        insert,
                        attrs: [],
                        element: wrapper
                            ? { depth, style, classes, forwarded: true }
                            : { depth, style, classes, text: textSource(node) },
                    });
                }
            }

            if (node.tagType !== 1) {
                visit(node.children, depth + 1, slot, loop);
            }
        }
    }

    visit(template.ast.children);
    const ordered = targets(entry);

    if (identities) {
        if (
            identities.length !== ordered.length ||
            ordered.some((site, index) => site.name !== identities[index].name)
        ) {
            throw new Error('Cannot safely match layers after this edit.');
        }

        ordered.forEach((site, index) => (site.id = identities[index].id));
    }

    for (const site of ordered) {
        if (loops.has(site.start)) {
            site.repeated = true;
            site.itemLabel = labelsByStart.has(site.start);
        }
    }

    const byStart = new Map(ordered.map((site) => [site.start, site]));
    // A copy must not repeat an id, a Vue key or a template ref. Inspect children
    // even when they are not editable sites (e.g. slots and conditional markup).
    const blocked = new WeakSet<ElementNode>();

    function checkIdentity(node: ElementNode, parent?: Site): boolean {
        // Navigation also works across fixed/conditional tags. Keep it independent of move safety.
        const site = byStart.get(node.loc.start.offset);

        if (site && parent) {
            site.selectionParent = parent.id;
        }

        const unsafe = node.props.some((attribute) => {
            let name: string;

            if (attribute.type === 6) {
                name = attribute.name;
            } else {
                if (attribute.name !== 'bind') {
                    return false;
                }

                if (attribute.arg?.type !== 4 || ! attribute.arg.isStatic) {
                    return true;
                }

                name = attribute.arg.content;
            }

            return /^(id|key|ref|ref[-_]?for|ref[-_]?key)$/i.test(name);
        });
        let childBlocked = false;

        for (const child of node.children) {
            if (child.type === 1 && checkIdentity(child, site ?? parent)) {
                childBlocked = true;
            }
        }

        if (unsafe || childBlocked) {
            blocked.add(node);
        }

        return unsafe || childBlocked;
    }

    for (const node of template.ast.children) {
        if (node.type === 1) {
            checkIdentity(node);
        }
    }

    function mark(nodes: TemplateChildNode[], parent = -1): number {
        let index = -1;

        for (const node of nodes) {
            if (node.type === 2 && ! node.content.trim()) {
                continue;
            }

            index++;

            if (node.type !== 1) {
                continue;
            }

            const site = byStart.get(node.loc.start.offset);

            if (
                ! site ||
                site.repeated ||
                node.props.some(
                    (attribute) =>
                        attribute.type === 7 &&
                        ['if', 'else-if', 'else', 'show', 'html', 'text', 'model'].includes(
                            attribute.name,
                        ),
                )
            ) {
                continue;
            }

            const end = node.loc.end.offset;
            const container =
                site.element &&
                ['div', 'main', 'section', 'article', 'aside', 'footer', 'header', 'nav'].includes(
                    node.tag,
                ) &&
                ! node.isSelfClosing;
            const close = container ? source.lastIndexOf('</', end - 1) : undefined;
            site.tree = { parent, index, end, close };

            if (blocked.has(node)) {
                site.tree.duplicateBlocked = true;
            }

            if (container) {
                site.tree.childCount = mark(node.children, site.start);
            }
        }

        return index + 1;
    }

    mark(template.ast.children);
    const edits: { start: number; end: number; text: string }[] = [];

    for (const { start, insert, id, element, slotText: plain, namedTexts } of targets(
        entry,
    ).reverse()) {
        const labels = Object.entries(namedTexts ?? {}).map(([name, label]) => ({ name, label }));

        if (plain) {
            labels.push({ name: 'default', label: plain });
        }

        for (const { name, label: slotText } of labels) {
            // Keep the text node and the original slot layout. No wrapper enters the component.
            const fallback = JSON.stringify(slotText.value).replace(
                /[<>&{}]/g,
                (character) => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'),
            );
            const key = name === 'default' ? id : id + ':' + name;
            edits.push({
                start: slotText.start,
                end: slotText.end,
                text: '{{ $canvasSlot(\'' + key + '\', ' + fallback + ') }}',
            });
        }

        const loop = loops.get(start);
        const address = loop ? `$canvasItem('${id}', ${loop.key})` : `'${id}'`;
        const itemLabel = labelsByStart.get(start);

        if (itemLabel) {
            edits.push({
                start: itemLabel.start,
                end: itemLabel.end,
                text: `$canvasLabel(${address}, ${itemLabel.value})`,
            });
        }

        const reference = existingRefs.has(start)
            ? ` @vue:mounted="$canvasRef('${id}')($event.component?.proxy ?? $event.el)" @vue:before-unmount="$canvasRef('${id}')(null)"`
            : ` :ref="$canvasRef(${address})"`;
        const marker =
            reference +
            (element ? ` :style="$canvasProps('${id}')"` : ` v-bind="$canvasProps('${id}')"`);
        const forwarding = element?.forwarded ? ` data-canvas-root="${id}"` : '';
        edits.push({ start: insert, end: insert, text: marker + forwarding });

        if (element?.classes) {
            const { attrStart, end, value } = element.classes;
            const binding = `:class="$canvasClass('${id}', ${encode(JSON.stringify(value))})"`;
            edits.push(
                element.classes.missing
                    ? { start: insert, end: insert, text: ' ' + binding }
                    : { start: attrStart, end: end + 1, text: binding },
            );
        }
    }

    let code = source;

    for (const edit of edits.sort((first, second) => second.start - first.start)) {
        code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
    }

    return { entry, code, imports };
}

// Only direct imports need text hit areas. Their props still belong to the
// component tag in the entry, and the marker never enters the reviewed source.
export function markPropText(source: string): string {
    if (! source.includes('{{') || source.includes('data-canvas-prop')) {
        return source;
    }

    const { entry } = instrumentEntry(source);
    let code = source;

    for (const site of entry.elements.reverse()) {
        const text = site.element?.text;

        if (text?.kind === 'prop') {
            code =
                code.slice(0, site.insert) +
                ' data-canvas-prop="' +
                text.key +
                '"' +
                code.slice(site.insert);
        }
    }

    return code;
}
