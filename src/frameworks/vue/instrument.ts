import { babelParse, compileScript, parse } from '@vue/compiler-sfc';

import { simpleStyle, type StaticStyle } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { pictureFile } from '../../core/images.ts';
import { type LiteralRange, literalValue } from '../shared/literal.ts';
import { type EntrySource, type Site, targets } from '../shared/nested.ts';
import { holdsMore } from '../shared/places.ts';
import { readsOnly } from '../shared/repetition.ts';
import { signature } from '../shared/signature.ts';
import {
    type Binding,
    bindPattern,
    type Instrumented,
    literalPlaces,
    readBindings,
    type TextExpression,
    textParts,
} from '../shared/textPlaces.ts';
import { addText, reserveTexts, textPlace } from '../shared/texts.ts';
import { needsText, slotOutlets } from './slotOutlets.ts';

import type { ClassList, ElementClasses } from '../../core/utilities.ts';
import type { Expression, Node } from '@babel/types';
import type {
    DirectiveNode,
    ElementNode,
    SimpleExpressionNode,
    TemplateChildNode,
} from '@vue/compiler-dom';

// A template can use an imported component as `TextField` or as `text-field`.
export function importName(tag: string): string {
    const name = camel(tag);

    return name[0].toUpperCase() + name.slice(1);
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

// Give a parsed part of the file the same positions as the file itself.
function offsetAt(start: number): { startIndex: number; startLine: number; startColumn: number } {
    return { startIndex: start, startLine: 1, startColumn: start };
}

function scriptString(value: string): string {
    return JSON.stringify(value).replace(
        /[<>&{}']/g,
        (character) => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'),
    );
}

function inAttribute(text: string): string {
    return encode(text).replaceAll('\'', '&#39;');
}

// Vue renders these elements once, so the canvas cannot follow them.
function isFrozen(node: ElementNode): boolean {
    // The Vue parser removes v-pre from the attribute list.
    return (
        /^<(?:[^>"']|"[^"]*"|'[^']*')*?\sv-pre(?=[\s/>])/.test(node.loc.source) ||
        node.props.some(
            (attribute) => attribute.type === 7 && ['once', 'memo'].includes(attribute.name),
        )
    );
}

function directive(node: ElementNode, name: string): DirectiveNode | undefined {
    return node.props.find((prop): prop is DirectiveNode => prop.type === 7 && prop.name === name);
}

// Vue keeps `ref` and `key` out of `$attrs`, so this object cannot replace a marker.
function isSlot(node: ElementNode): boolean {
    return node.tag === 'template' && !! directive(node, 'slot');
}

// The contents of this slot are in this file, and get no values from the component.
function isFixedSlot(node: ElementNode): boolean {
    const slot = directive(node, 'slot');

    return (
        isSlot(node) &&
        ! slot!.exp &&
        (! slot!.arg || (slot!.arg.type === 4 && slot!.arg.isStatic)) &&
        node.props.every(
            ({ type, name }) => type === 7 && ['slot', 'if', 'else-if', 'else'].includes(name),
        )
    );
}

function isAlternative(node: ElementNode): boolean {
    return !! directive(node, 'else') || !! directive(node, 'else-if');
}

// An animation and a cache work with one child.
function takesMore({ tag }: ElementNode): boolean {
    return /^(?:component|teleport)$/i.test(tag);
}

// These components of Vue only move, keep or animate what is in them. A tag that the code chooses
// while it runs can be anything, so only its contents are sure.
function isPassive(node: ElementNode): boolean {
    return /^(?:component|transition(?:-group)?|base-transition|keep-alive|teleport|suspense)$/.test(
        node.tag.replace(/\B([A-Z])/g, '-$1').toLowerCase(),
    );
}

function passesAttributes(prop: DirectiveNode): boolean {
    return (
        prop.name === 'bind' &&
        ! prop.arg &&
        prop.exp?.type === 4 &&
        prop.exp.content.trim() === '$attrs'
    );
}

function slotName(node: ElementNode): string {
    const name = directive(node, 'slot')?.arg;

    return name?.type === 4 && name.isStatic ? name.content : 'default';
}

// These attributes show text. Other attributes only change how an element works.
const textAttributes = new Set(['placeholder', 'title', 'alt', 'aria-label', 'label']);

// The parts of an image that an edit can write. The code can also choose them.
function imagePlaces(
    node: ElementNode,
    insert: number,
    pictures: ReadonlyMap<string, string>,
): Pick<NonNullable<Site['element']>, 'image' | 'alt'> {
    if (node.tag !== 'img') {
        return {};
    }

    const places: ReturnType<typeof imagePlaces> = { alt: { start: insert, end: insert } };

    for (const prop of node.props) {
        const { start, end } = prop.loc;
        const range = { start: start.offset, end: end.offset };

        if (prop.type === 7) {
            const name = prop.name === 'bind' ? prop.arg?.loc.source : undefined;
            const address = pictures.get(prop.exp?.loc.source ?? '');

            if (name === 'src' && address) {
                places.image = { ...range, address };
            } else if (prop.name === 'bind' && (! name || name === 'alt')) {
                delete places.alt;
            }
        } else if (prop.name === 'src') {
            places.image = { ...range, address: prop.value?.content ?? '' };
        } else if (prop.name === 'alt') {
            places.alt = { ...range, value: prop.value?.content ?? '' };
        }
    }

    return places;
}

function isPropsCall(node?: Node | null): boolean {
    if (node?.type !== 'CallExpression' || node.callee.type !== 'Identifier') {
        return false;
    }

    const { callee, arguments: values } = node;

    return callee.name === 'withDefaults' ? isPropsCall(values[0]) : callee.name === 'defineProps';
}

export function instrumentEntry(
    source: string,
    utilities?: (
        value: string,
        style?: StaticStyle,
        container?: boolean,
        root?: boolean,
    ) => ElementClasses,
    identities?: { name: string; id: string }[],
    resolved?: ReadonlyMap<string, string>,
    definition = false,
): Instrumented {
    const entry: EntrySource = { source, sites: [], elements: [] };
    const imports = new Map(resolved);
    const expressions: TextExpression[] = [];
    const bindings: Binding[] = [];
    const untouched = { entry, code: source, imports, expressions, bindings };
    // The imported components, with the address that they come from.
    const importedTags = new Map<string, string>();
    const pictures = new Map<string, string>();
    const { descriptor } = parse(source);
    const template = descriptor.template;
    const script = descriptor.scriptSetup;

    if (! template?.ast || template.lang || /\$canvas(?:Ref|Root|Props|Class|Text)/.test(source)) {
        return untouched;
    }

    const markup = { start: template.loc.start.offset, end: template.loc.end.offset };
    const slots = slotOutlets(template.ast.children);

    if (Object.keys(slots).length) {
        entry.slots = slots;
    }

    if (needsText(template.ast.children)) {
        entry.needsText = true;
    }

    let ast;

    try {
        ast = babelParse(script?.content ?? '', {
            sourceType: 'module',
            ...offsetAt(script?.loc.start.offset ?? 0),
            plugins:
                script?.lang === 'ts'
                    ? ['typescript', 'decorators-legacy']
                    : ['typescript', 'jsx', 'decorators-legacy'],
        });
    } catch {
        // Nonstandard script syntax can still be handled by the project's Vite plugins.
        return untouched;
    }

    bindings.push(...readBindings(ast.program.body));

    for (const stmt of ast.program.body) {
        if (stmt.type !== 'ImportDeclaration' || stmt.importKind === 'type') {
            continue;
        }

        for (const spec of stmt.specifiers) {
            if (spec.type === 'ImportDefaultSpecifier' && pictureFile.test(stmt.source.value)) {
                pictures.set(spec.local.name, stmt.source.value);
            }

            if (spec.type === 'ImportDefaultSpecifier' && stmt.source.value.endsWith('.vue')) {
                imports.set(spec.local.name, stmt.source.value);
            }

            if (
                stmt.source.value !== 'vue' &&
                (spec.type === 'ImportDefaultSpecifier' ||
                    (spec.type === 'ImportSpecifier' && spec.importKind !== 'type'))
            ) {
                importedTags.set(spec.local.name, stmt.source.value);
            }
        }
    }

    const version = signature(template.content + (script?.content ?? ''));
    const declaresProps = ast.program.body.some(
        (stmt) =>
            (stmt.type === 'ExpressionStatement' && isPropsCall(stmt.expression)) ||
            (stmt.type === 'VariableDeclaration' &&
                stmt.declarations.some((decl) => isPropsCall(decl.init))),
    );
    let kinds: ReturnType<typeof compileScript>['bindings'] | null;

    // Vue lists the props of the component. It cannot read a type from another file here.
    function propKinds(): typeof kinds {
        if (kinds === undefined) {
            try {
                kinds = compileScript(descriptor, { id: 'canvas-text' }).bindings ?? null;
            } catch {
                kinds = null;
            }
        }

        return kinds;
    }

    // A name in the template is a prop, unless the script or the template around it has the name.
    function ownProp(expression: string, at: number): string | undefined {
        const [, owner, name] = /^(?:([\w$]+)\.)?([a-zA-Z][\w]*)$/.exec(expression) ?? [];

        if (! name || ! declaresProps) {
            return;
        }

        const binding = bindings.findLast(
            (candidate) =>
                candidate.name === (owner ?? name) && candidate.start <= at && at <= candidate.end,
        );
        const fromProps = isPropsCall(binding?.node);
        let key: string | undefined = name;

        if (owner) {
            key = owner === '$props' || (fromProps && ! binding!.keys.length) ? name : undefined;
        } else if (binding) {
            key = fromProps ? binding.keys[0] : undefined;
        }

        if (! key || key in Object.prototype) {
            return;
        }

        const known = propKinds();

        return ! known || known[key] === 'props' ? key : undefined;
    }

    // Slot content belongs to this file but is projected by another component.
    // Separate counters preserve existing IDs outside slots on reconnect.
    const counts = {
        leaf: 0,
        row: 0,
        spread: 0,
        svg: 0,
        e: 0,
        c: 0,
        se: 0,
        sc: 0,
        re: 0,
        rc: 0,
        imported: 0,
        added: 0,
        inside: 0,
        conditional: 0,
    };

    // Layers that Penbend did not show before, with everything in them. Each kind has its own
    // counter, because a design keeps its changes by these ids.
    type Added = 'inside' | 'conditional';

    const inside = new Map<number, Added>();
    const existingRefs = new Set<number>();

    function nextId(key: keyof typeof counts): string {
        return key + counts[key]++ + '_' + version;
    }

    const roots = template.ast.children.filter((node) => node.type === 1);

    // The key of each layer in a list, by its position.
    const loops = new Map<number, string>();

    function rowKey(node: ElementNode): string | undefined {
        const key = node.props.find(
            (prop): prop is DirectiveNode =>
                prop.type === 7 &&
                prop.name === 'bind' &&
                prop.arg?.type === 4 &&
                prop.arg.content === 'key',
        )?.exp;
        const expression = key?.type === 4 ? parseExpression(key) : undefined;

        if (key?.type !== 4 || ! expression || ! readsOnly(expression)) {
            return;
        }

        const position = rowPosition(node);

        // Vue accepts an empty key. The rows still need an address of their own.
        return position ? `(${key.content.trim()}) ?? 'row ' + ${position}` : key.content.trim();
    }

    // The name of the position in the list. Add a name if the code has none.
    const positions: { start: number; end: number; text: string }[] = [];

    function rowPosition(node: ElementNode): string | undefined {
        const { value, key } = directive(node, 'for')?.forParseResult ?? {};

        if (key) {
            return key.type === 4 && /^[\w$]+$/.test(key.content) ? key.content : undefined;
        }

        if (value?.type !== 4) {
            return;
        }

        const [start, end] = [value.loc.start.offset, value.loc.end.offset];

        if (source.slice(start, end) !== value.content) {
            return;
        }

        const open = source.slice(0, start).trimEnd().endsWith('(');
        const name = '$canvasRow';
        positions.push(
            { start, end: start, text: open ? '' : '(' },
            { start: end, end, text: ', ' + name + (open ? '' : ')') },
        );

        return name;
    }

    // Assign existing site IDs before walking newly supported native switch children.
    const switchChildren: (() => void)[] = [];

    function visit(
        nodes: TemplateChildNode[],
        depth = 0,
        slot?: string,
        inherited?: string,
        inner?: Added,
    ): void {
        for (const node of nodes) {
            if (node.type !== 1) {
                continue;
            }

            if (isFrozen(node)) {
                continue;
            }

            let loop = inherited;

            if (directive(node, 'for')) {
                loop = rowKey(node);

                if (inherited || ! loop) {
                    continue;
                }
            }

            if (loop) {
                loops.set(node.loc.start.offset, loop);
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

            const name = importName(node.tag);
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

            const native = nativeSwitch(node);
            // Only the contents of a component of Vue itself are layers.
            const passive = node.tagType === 1 && ! native && isPassive(node);
            // The file of this component is not in the project.
            const foreign =
                node.tagType === 1 && ! wrapper && ! native && ! passive && ! imports.has(name);
            const known = foreign && importedTags.has(name) && ! node.children.length;

            if (inner || passive || (foreign && ! known)) {
                inside.set(node.loc.start.offset, inner ?? 'inside');
            }

            // Imported controls can render a single native element without exposing
            // an editable SFC. Keep model bindings out of the prop editor.
            const leaf =
                foreign ||
                (node.tagType === 1 &&
                    ! wrapper &&
                    ! node.children.length &&
                    importedTags.has(name) &&
                    node.props.some((prop) => prop.type === 7 && prop.name === 'model'));

            if (! wrapper && ! leaf && node.tagType === 1 && imports.has(name)) {
                const start = node.loc.start.offset;
                const insert = node.props.at(-1)?.loc.end.offset ?? start + node.tag.length + 1;
                const site: Site = {
                    name,
                    id: '',
                    line: node.loc.start.line,
                    start,
                    end: node.loc.end.offset,
                    insert,
                    attrs: [],
                };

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
                            // The canvas needs this short form for its own props.
                            if (currentAttribute.loc.source.startsWith(':=')) {
                                skip = true;
                                break;
                            }

                            site.spread = true;
                            continue;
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

                // A component tag can be changed without moving it through a
                // conditional. Leave invocations with slot content alone.
                if (! node.children.length && ! site.spread) {
                    site.componentEnd = node.loc.end.offset;
                }

                if (! skip) {
                    if (inner) {
                        site.id = nextId(inner);
                    } else if (loop) {
                        site.id = nextId('row');
                    } else if (site.spread) {
                        site.id = nextId('spread');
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

                    entry.sites.push(site);
                }

                visitSlots(node, depth + 1, 'default', loop, inner);

                continue;
            }

            if (
                wrapper ||
                leaf ||
                ((node.tagType === 0 || native) &&
                    (node.ns === 0 || node.tag === 'svg') &&
                    /^[a-z][a-z0-9]*$/.test(node.tag) &&
                    ! ['script', 'style', 'template'].includes(node.tag))
            ) {
                let skip = false;
                let style: StaticStyle | undefined;
                // These tags were not layers before. Their own counter keeps the ids of the others.
                let added = leaf && hasRef;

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
                    } else if (passesAttributes(p)) {
                        added = true;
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
                        const styled = utilities('', style, container, root);

                        if (styled.fields.length) {
                            classes = {
                                value: '',
                                attrStart: insert,
                                start: insert,
                                end: insert,
                                ...styled,
                                missing: true,
                            };
                        }
                    } else if (utilities && ! dynamic && attr?.type === 6 && attr.value) {
                        const { loc } = attr.value;
                        const value = loc.source.slice(1, -1);

                        if (/^["']/.test(loc.source) && ! value.includes('&')) {
                            const styled = utilities(value, style, container, root);

                            if (styled.fields.length || styled.classStyles.length) {
                                classes = {
                                    value,
                                    attrStart: attr.loc.start.offset,
                                    start: loc.start.offset + 1,
                                    end: loc.end.offset - 1,
                                    ...styled,
                                };
                            }
                        }
                    }

                    let id: string;

                    const kind = inside.get(start);

                    if (kind) {
                        id = nextId(kind);
                    } else if (added) {
                        id = nextId('added');
                    } else if (leaf) {
                        // New imports must not renumber stored native or repeated edits.
                        id = nextId('leaf');
                    } else if (node.tag === 'svg') {
                        id = nextId('svg');
                    } else if (loop) {
                        id = nextId('row');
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
                        end: node.loc.end.offset,
                        insert,
                        attrs: [],
                        element: {
                            depth,
                            style,
                            classes,
                            ...(wrapper || leaf ? { forwarded: leaf ? 'leaf' : 'container' } : {}),
                            ...(leaf && ! imports.has(name)
                                ? { origin: importedTags.get(name) }
                                : {}),
                            ...imagePlaces(node, insert, pictures),
                        },
                    });
                }
            }

            if (native) {
                switchChildren.push(() => visit(node.children, depth + 1, slot, loop, inner));
            } else if (wrapper) {
                visit(node.children, depth + 1, slotName(node), loop, inner);
            } else if (passive) {
                visitSlots(node, depth, slot, loop, inner ?? 'inside');
            } else if (foreign) {
                visitSlots(node, depth + 1, 'default', loop, inner ?? 'inside');
            } else if (node.tagType !== 1) {
                visit(node.children, depth + 1, slot, loop, inner);
            }
        }
    }

    // The contents of a component are in this file. Leave out a slot that gets values from the
    // component, because the component can repeat it.
    function visitSlots(
        node: ElementNode,
        depth: number,
        slot: string | undefined,
        loop: string | undefined,
        inner: Added | undefined,
    ): void {
        for (const child of node.children) {
            if (child.type !== 1) {
                continue;
            }

            const name = directive(child, 'slot');

            if (! name) {
                visit([child], depth, slot, loop, inner);
            } else if (isFixedSlot(child)) {
                const key = slotName(child);
                const kind = child.props.length > 1 ? 'conditional' : inner;
                visit(child.children, depth, slot && key, loop, kind);
            }
        }
    }

    visit(template.ast.children);

    for (const visitChildren of switchChildren) {
        visitChildren();
    }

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

    // The end of the contents of a layer, if it can hold more.
    function closeOf(node: ElementNode): number | undefined {
        const children = node.children.filter((child) => child.type === 1);
        const contents = children.find(
            (child) => child.tag === 'template' && slotName(child) === 'default' && isSlot(child),
        );

        if (node.isSelfClosing || directive(node, 'html') || directive(node, 'text')) {
            return;
        }

        if (node.tagType !== 1 || nativeSwitch(node)) {
            return holdsMore(node.tag, children.length > 0)
                ? source.lastIndexOf('</', node.loc.end.offset - 1)
                : undefined;
        }

        // Without contents, the slots of the component say what it takes.
        if (! contents && ! children.some((child) => ! isSlot(child))) {
            return;
        }

        if (directive(node, 'slot') || (contents && ! isFixedSlot(contents))) {
            return;
        }

        return source.lastIndexOf('</', (contents ?? node).loc.end.offset - 1);
    }

    function markPlaces(nodes: TemplateChildNode[], parent: number, open: boolean): void {
        const elements = nodes.filter((node) => node.type === 1);

        for (const [index, node] of elements.entries()) {
            const { start } = node.loc;
            const site = byStart.get(start.offset);
            const next = elements[index + 1];
            // Two parts of a condition stay together, and a list has no place between its rows.
            const beside = open && ! directive(node, 'for');
            const close = site && closeOf(node);

            if (site) {
                site.place = {
                    parent,
                    index,
                    ...(beside && ! isAlternative(node) ? { before: true } : {}),
                    ...(beside && ! (next && isAlternative(next)) ? { after: true } : {}),
                    ...(close === undefined ? {} : { close }),
                };
            }

            // A template draws nothing, so its contents are in the layer around it.
            if (node.tagType === 3) {
                markPlaces(node.children, start.offset, open || isSlot(node));
            } else if (node.tagType === 1 && isPassive(node) && ! nativeSwitch(node)) {
                markPlaces(node.children, start.offset, takesMore(node));
            } else {
                const holds =
                    node.tagType === 1 ||
                    holdsMore(
                        node.tag,
                        node.children.some((child) => child.type === 1),
                    );
                markPlaces(node.children, start.offset, holds);
            }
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
                site.element?.forwarded === 'leaf' ||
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
    markPlaces(template.ast.children, -1, false);
    const edits: { start: number; end: number; text: string }[] = [...positions];
    const scope = definition ? signature(source) : '';

    // A row reports its own key, so the same template can show a different text in each row.
    function addressOf(site: Site): string {
        const id = definition ? scope + ':' + ordered.indexOf(site) : site.id;
        const loop = loops.get(site.start);

        return loop ? `$canvasItem('${id}', ${loop})` : `'${id}'`;
    }

    // Read each expression on its own. The project's plugins can support more syntax.
    function parseExpression(node: SimpleExpressionNode, suffix = ''): Expression | undefined {
        const { start, end } = node.loc;

        // An HTML entity in the expression changes the positions.
        if (source.slice(start.offset, end.offset) !== node.content) {
            return;
        }

        try {
            const [statement] = babelParse('(' + node.content + ')' + suffix, {
                plugins: ['typescript'],
                ...offsetAt(start.offset - 1),
            }).program.body;

            return statement?.type === 'ExpressionStatement' ? statement.expression : undefined;
        } catch {
            return undefined;
        }
    }

    function addExpression(
        site: Site,
        prefix: string,
        node: SimpleExpressionNode,
        attribute = false,
    ): void {
        const { start, end } = node.loc;
        const expression = parseExpression(node);
        const parts = expression ? textParts(expression) : [undefined];

        for (const part of parts) {
            const fixed = part?.type === 'TemplateElement' && (part.value.cooked ?? '');

            if (fixed !== false && ! fixed.trim()) {
                continue;
            }

            const range = { start: part?.start ?? start.offset, end: part?.end ?? end.offset };
            const text = addText(site, prefix, {
                ...range,
                prop: fixed
                    ? undefined
                    : ownProp(source.slice(range.start, range.end).trim(), range.start),
                places: part ? literalPlaces(part, { code: source, markup }) : [],
            });
            const call = `$canvasText(${addressOf(site)}, '${text.key}', `;
            const open = fixed ? '${' + call + scriptString(fixed) + ')}' : call;

            if (part && ! text.prop && ! text.places.length) {
                expressions.push({ text, node: part });
            }

            edits.push({
                start: range.start,
                end: fixed ? range.end : range.start,
                text: attribute ? inAttribute(open) : open,
            });

            if (! fixed) {
                edits.push({ start: range.end, end: range.end, text: ')' });
            }
        }
    }

    function addFixed(
        site: Site,
        prefix: string,
        start: number,
        end: number,
        value: string,
    ): string {
        const place = textPlace(source, start, end, value);
        const text = addText(site, prefix, { start: place.start, end: place.end, places: [place] });

        return `$canvasText(${addressOf(site)}, '${text.key}', ${scriptString(value)})`;
    }

    function readAttributes(node: ElementNode, site: Site): void {
        for (const attribute of node.props) {
            if (attribute.type === 6) {
                if (
                    site.element &&
                    textAttributes.has(attribute.name) &&
                    attribute.value &&
                    ! (site.element.alt && attribute.name === 'alt')
                ) {
                    const { start, end } = attribute.value.loc;
                    const quoted = /^["']/.test(attribute.value.loc.source) ? 1 : 0;
                    const value = attribute.value.content;

                    if (value.trim()) {
                        const call = addFixed(
                            site,
                            '$attr-' + attribute.name,
                            start.offset + quoted,
                            end.offset - quoted,
                            value,
                        );
                        edits.push({
                            start: attribute.loc.start.offset,
                            end: attribute.loc.end.offset,
                            text: ':' + attribute.name + '="' + inAttribute(call) + '"',
                        });
                    }
                }

                continue;
            }

            if (attribute.exp?.type !== 4) {
                continue;
            }

            if (['text', 'html'].includes(attribute.name)) {
                addExpression(site, '$text', attribute.exp, true);
            } else if (
                attribute.name === 'bind' &&
                attribute.arg?.type === 4 &&
                attribute.arg.isStatic
            ) {
                const name = attribute.arg.content;
                const shows = site.element
                    ? textAttributes.has(name)
                    : site.attrs.some((item) => item.key === camel(name) && item.locked);

                if (shows) {
                    const key = '$attr-' + (site.element ? name : camel(name));
                    addExpression(site, key, attribute.exp, true);
                }
            }
        }
    }

    interface TextOwner {
        site?: Site;
        prefix: string;
    }

    // A text belongs to the nearest layer around it. SVG has no layers, but its texts are still
    // visible. The new layers take texts of another layer. Keep the place of such a text there, so
    // that a change of a design never goes to the next text.
    function readTexts(
        nodes: TemplateChildNode[],
        { site: owner, prefix }: TextOwner = { prefix: '$text' },
        previous: TextOwner = { site: owner, prefix },
    ): void {
        function reserve(count: number): void {
            if (previous.site && previous.site !== owner) {
                const added = (owner?.texts?.length ?? 0) - count;
                reserveTexts(previous.site, previous.prefix, added);
            }
        }

        for (const node of nodes) {
            const count = owner?.texts?.length ?? 0;

            if (node.type === 2 && owner && node.content.trim()) {
                const { start, end } = node.loc;
                const call = addFixed(owner, prefix, start.offset, end.offset, node.content);
                edits.push({
                    start: start.offset,
                    end: end.offset,
                    text: '{{ ' + call + ' }}',
                });
                reserve(count);
            }

            if (node.type === 5 && owner && node.content.type === 4) {
                addExpression(owner, prefix, node.content);
                reserve(count);
            }

            if (node.type !== 1 || ['script', 'style'].includes(node.tag) || isFrozen(node)) {
                continue;
            }

            const site = byStart.get(node.loc.start.offset);
            const slot = directive(node, 'slot');

            bindings.push(...aliases(node));

            if (site) {
                readAttributes(node, site);
            }

            const name = slot?.arg?.type === 4 && slot.arg.isStatic ? slot.arg.content : undefined;

            function ownerOf(parent: TextOwner, layer?: Site): TextOwner {
                if (layer) {
                    return { site: layer, prefix: '$text' };
                }

                const key = name === 'default' ? '$text' : name && '$slot-' + name;

                return { ...parent, ...(key ? { prefix: key } : {}) };
            }

            const isNew = inside.has(node.loc.start.offset);
            readTexts(
                node.children,
                ownerOf({ site: owner, prefix }, site),
                ownerOf(previous, isNew ? undefined : site),
            );
        }
    }

    // The names that v-for and v-slot add inside an element.
    function aliases(node: ElementNode): Binding[] {
        const range = { start: node.loc.start.offset, end: node.loc.end.offset };
        const loop = directive(node, 'for')?.forParseResult;
        const list = loop?.source.type === 4 ? parseExpression(loop.source) : undefined;
        const names = [
            { alias: loop?.value, value: { node: list, keys: ['*'] } },
            { alias: loop?.key },
            { alias: loop?.index },
            { alias: directive(node, 'slot')?.exp },
        ];

        return names.flatMap(({ alias, value }) => {
            const pattern = alias?.type === 4 ? parseExpression(alias, ' => 0') : undefined;

            return pattern?.type === 'ArrowFunctionExpression'
                ? pattern.params.flatMap((param) => bindPattern(param, range, value))
                : [];
        });
    }

    readTexts(template.ast.children);

    for (let index = ordered.length - 1; index >= 0; index--) {
        const { start, insert, id, element, texts, spread } = ordered[index];
        const address = encode(addressOf(ordered[index]));

        if (definition) {
            // Observe the actual vnode without taking over refs.
            const track = `$canvasMark($event, ${address})`;
            const props = element && texts?.flatMap((text) => text.prop ?? []);
            let text = ` @vue:mounted="${track}" @vue:updated="${track}"`;

            // Only this attribute shows if a style on the tag reaches the root of the component.
            if (element?.forwarded) {
                text += ` :data-canvas-root="${address}"`;
            }

            if (props?.length) {
                text += ' data-canvas-prop="' + props.join(' ') + '"';
            }

            edits.push({ start: insert, end: insert, text });
            continue;
        }

        let reference = existingRefs.has(start)
            ? ` @vue:mounted="$canvasRef('${id}')($event.component?.proxy ?? $event.el)" @vue:before-unmount="$canvasRef('${id}')(null)"`
            : ` :ref="$canvasRef(${address})"`;

        if (element?.forwarded === 'leaf') {
            const root = `$canvasRoot(${address})`;
            reference = existingRefs.has(start)
                ? ` @vue:mounted="${root}($event.component?.proxy ?? $event.el)" @vue:before-unmount="${root}(null)"`
                : ` :ref="${root}"`;
            reference += ` :data-canvas-root="${address}"`;
        }

        let props = element ? ':style' : 'v-bind';

        // A tag cannot have v-bind twice. The short form without a name does the same.
        if (spread) {
            props = ':';
        }

        const marker = `${reference} ${props}="$canvasProps('${id}')"`;
        const forwarding = element?.forwarded === 'container' ? ` data-canvas-root="${id}"` : '';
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

    return { entry, code, imports, expressions, bindings, markup };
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
        const props = site.texts?.flatMap((text) => text.prop ?? []);

        if (props?.length) {
            const marker = ' data-canvas-prop="' + props.join(' ') + '"';
            code = code.slice(0, site.insert) + marker + code.slice(site.insert);
        }
    }

    return code;
}
