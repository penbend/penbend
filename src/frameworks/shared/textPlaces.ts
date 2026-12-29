import { placeAddress, type SiteText, textPlace, type TextPlace } from './texts.ts';

import type { ClassList, ClassPlace } from '../../core/utilities.ts';
import type { EntrySource } from './nested.ts';
import type { Expression, Node, Statement } from '@babel/types';

// A name in the code, the range where it is valid and the value that it has.
export interface Binding {
    name: string;
    start: number;
    end: number;
    node?: Node | null;
    // The way from the value to this name. An asterisk is any member.
    keys: string[];
    imported?: { from: string; name: string };
}

export interface SourceFile {
    path?: string;
    // The full name of the file, to find its imports.
    file: string;
    code: string;
    body: Statement[];
    bindings: Binding[];
    // The range where a script string also needs HTML entities.
    markup?: Range;
}

export interface TextExpression {
    text: SiteText;
    node: Node;
}

// An expression that gives an element its classes.
export interface ClassExpression {
    list: ClassList;
    node: Node;
}

export interface Instrumented {
    entry: EntrySource;
    code: string;
    imports: Map<string, string>;
    // The parts of the texts that need a search for their place in the code.
    expressions: TextExpression[];
    classes: ClassExpression[];
    bindings: Binding[];
    // The range where a script string also needs HTML entities.
    markup?: Range;
}

export interface TextFiles {
    open(specifier: string, importer: string): Promise<SourceFile | undefined>;
    languages(): Promise<SourceFile[]>;
}

type Value = Pick<Binding, 'node' | 'keys'>;

type Range = Pick<Binding, 'start' | 'end'>;

const everywhere: Range = { start: -1, end: Infinity };
const sameList = new Set(['filter', 'slice', 'sort', 'toSorted', 'reverse', 'toReversed']);
const perItem = new Set(['map', 'flatMap', 'filter', 'find', 'forEach']);
// These calls keep the text that they receive.
const holders = new Set(
    [
        'ref shallowRef reactive shallowReactive readonly computed markRaw freeze',
        'useState useMemo useRef values',
    ].flatMap((names) => names.split(' ')),
);

export function nodesIn(node: Node): Node[] {
    return Object.values(node)
        .flat()
        .filter((value) => value && typeof value === 'object' && typeof value.type === 'string');
}

// A string in the code. Its position excludes the quotes.
export function literalPlaces(
    node: Node,
    { path, code, markup }: Pick<SourceFile, 'path' | 'code' | 'markup'>,
): TextPlace[] {
    const template = node.type === 'TemplateElement';

    if (! template && node.type !== 'StringLiteral') {
        return [];
    }

    const value = template ? (node.value.cooked ?? '') : node.value;
    const start = template ? node.start! : node.start! + 1;
    const end = template ? node.end! : node.end! - 1;
    const quote = template ? '`' : code[start - 1];
    const encoded = !! markup && markup.start < start && end < markup.end;

    return value.trim() ? [textPlace(code, start, end, value, { path, quote, encoded })] : [];
}

function folderOf(file: string): string {
    return file.slice(0, file.lastIndexOf('/') + 1);
}

function isFunction(node?: Node | null): node is Extract<Node, { params: unknown[] }> {
    return !! node && /Function|ObjectMethod/.test(node.type) && 'params' in node;
}

function memberName(node: Node): string | undefined {
    if (node.type === 'Identifier') {
        return node.name;
    }

    return node.type === 'StringLiteral' || node.type === 'NumericLiteral'
        ? String(node.value)
        : undefined;
}

// Give each name in a pattern such as `{ label }` or `[label]` its part of the value.
export function bindPattern(
    pattern: Node | null | undefined,
    range: Range,
    value?: Value,
): Binding[] {
    function part(target: Node | null, key: string): Binding[] {
        return bindPattern(target, range, value && { ...value, keys: [...value.keys, key] });
    }

    switch (pattern?.type) {
        case 'Identifier':
            return [{ keys: [], ...value, ...range, name: pattern.name }];
        case 'AssignmentPattern':
            return bindPattern(pattern.left, range, value ?? { node: pattern.right, keys: [] });
        case 'RestElement':
            return bindPattern(pattern.argument, range);
        case 'ArrayPattern':
            return pattern.elements.flatMap((item, index) => part(item, String(index)));
        case 'ObjectPattern':
            return pattern.properties.flatMap((property) =>
                property.type === 'RestElement'
                    ? bindPattern(property, range)
                    : part(property.value, memberName(property.key) ?? '*'),
            );
        default:
            return [];
    }
}

export function readBindings(body: Node[]): Binding[] {
    const bindings: Binding[] = [];

    function visit(node: Node, range: Range, item?: Value): void {
        let inner = range;

        if (node.type === 'ImportDeclaration') {
            for (const spec of node.specifiers) {
                let name = 'default';

                if (spec.type === 'ImportSpecifier') {
                    name = memberName(spec.imported)!;
                } else if (spec.type === 'ImportNamespaceSpecifier') {
                    name = '*';
                }

                const imported = { from: node.source.value, name };
                bindings.push({ name: spec.local.name, ...everywhere, keys: [], imported });
            }

            return;
        }

        if (node.type === 'VariableDeclarator') {
            bindings.push(...bindPattern(node.id, range, { node: node.init, keys: [] }));
        }

        if (isFunction(node)) {
            if ('id' in node && node.id) {
                bindings.push({ name: node.id.name, ...range, node, keys: [] });
            }

            inner = { start: node.start!, end: node.end! };
            node.params.forEach((param, index) =>
                bindings.push(...bindPattern(param, inner, index ? undefined : item)),
            );
        }

        const list =
            node.type === 'CallExpression' &&
            node.callee.type === 'MemberExpression' &&
            perItem.has(memberName(node.callee.property) ?? '')
                ? { node: node.callee.object, keys: ['*'] }
                : undefined;

        for (const child of nodesIn(node)) {
            visit(child, inner, list);
        }
    }

    for (const node of body) {
        visit(node, everywhere);
    }

    return bindings;
}

function results(fn: Node): Node[] {
    if (! isFunction(fn) || ! ('body' in fn) || fn.body?.type !== 'BlockStatement') {
        return isFunction(fn) && 'body' in fn && fn.body ? [fn.body as Node] : [];
    }

    function visit(node: Node): Node[] {
        if (node.type === 'ReturnStatement') {
            return node.argument ? [node.argument] : [];
        }

        return isFunction(node) ? [] : nodesIn(node).flatMap(visit);
    }

    return visit(fn.body);
}

// Split `Hello ${name}` and 'Hello ' + name. Every other expression is one part.
export function textParts(node: Expression): Node[] {
    if (node.type === 'TemplateLiteral' && node.expressions.length) {
        return [...node.quasis, ...node.expressions].sort(
            (first, second) => first.start! - second.start!,
        );
    }

    if (node.type === 'BinaryExpression' && node.operator === '+') {
        const parts = [node.left as Expression, node.right].map(textParts);
        const joins = [node.left, node.right].some(
            (side, index) =>
                parts[index].length > 1 || /^(String|Template)Literal$/.test(side.type),
        );

        return joins ? parts.flat() : [node];
    }

    return [node];
}

// A part of a string next to an expression, such as `bg-` in `bg-${color} p-4`, is no whole class.
function wholeClasses(
    node: Node,
    file: SourceFile,
    isFirst: boolean,
    isLast: boolean,
): TextPlace[] {
    return literalPlaces(node, file).flatMap((place) => {
        const { start, end, value } = place;
        const before = isFirst ? '' : /^\S*\s*/.exec(file.code.slice(node.start!, end))![0];
        const after = isLast ? '' : /\s*\S*$/.exec(file.code.slice(start, node.end!))![0];
        const from = Math.max(start, node.start! + before.length);
        const to = Math.min(end, node.end! - after.length);

        if (from === start && to === end) {
            return [place];
        }

        // With an escaped character, the positions in the value are not those in the code.
        return from < to && end - start === value.length
            ? [{ ...place, start: from, end: to, value: value.slice(from - start, to - start) }]
            : [];
    });
}

function exportNames(body: Statement[]): string[] {
    return body.flatMap((statement) => {
        if (statement.type === 'ExportDefaultDeclaration') {
            return ['default'];
        }

        if (statement.type !== 'ExportNamedDeclaration') {
            return [];
        }

        const { declaration, specifiers } = statement;
        const names = specifiers.map((item) => memberName(item.exported));

        if (declaration?.type === 'VariableDeclaration') {
            names.push(
                ...declaration.declarations.map(({ id }) =>
                    id.type === 'Identifier' ? id.name : undefined,
                ),
            );
        }

        return names.filter((name) => name !== undefined);
    });
}

// Follow each expression to the fixed texts that it can show. This never runs
// project code, so a text without a fixed place gets no places.
export async function findPlaces(
    { entry, expressions, classes, bindings, markup }: Instrumented,
    file: string,
    files?: TextFiles,
    isClass: (name: string) => boolean = () => false,
): Promise<void> {
    const component: SourceFile = { file, code: entry.source, body: [], bindings, markup };

    interface Found {
        node?: Node | null;
        keys: string[];
        file: SourceFile;
    }

    async function exported(name: string, file: SourceFile): Promise<Found | undefined> {
        for (const statement of file.body) {
            if (statement.type === 'ExportDefaultDeclaration' && name === 'default') {
                return { node: statement.declaration, keys: [], file };
            }

            if (statement.type !== 'ExportNamedDeclaration') {
                continue;
            }

            for (const spec of statement.specifiers) {
                if (spec.type !== 'ExportSpecifier' || memberName(spec.exported) !== name) {
                    continue;
                }

                if (! statement.source) {
                    return define(spec.local.name, 0, file);
                }

                const source = await files?.open(statement.source.value, file.file);

                return source && exported(spec.local.name, source);
            }
        }

        return name === 'default' ? undefined : define(name, 0, file);
    }

    async function define(name: string, at: number, file: SourceFile): Promise<Found | undefined> {
        const [first, second] = file.bindings
            .filter((item) => item.name === name && item.start <= at && at <= item.end)
            .sort((left, right) => right.start - left.start);

        // Two declarations in one scope leave the value unknown.
        if (! first || (second && second.start === first.start)) {
            return;
        }

        if (! first.imported) {
            return { node: first.node, keys: first.keys, file };
        }

        const source = await files?.open(first.imported.from, file.file);

        return source && exported(first.imported.name, source);
    }

    async function translations(key: string, depth: number): Promise<TextPlace[]> {
        const keys = key.replace(/^[\w-]+:/, '').split('.');
        const languages = (await files?.languages()) ?? [];
        const found = await Promise.all(
            languages.map(async (file) => {
                const messages = await Promise.all(
                    exportNames(file.body).map((name) => exported(name, file)),
                );

                // The texts can stand below the name of a language or of a group.
                return Promise.all(
                    messages.flatMap((item) =>
                        item
                            ? [keys, ['*', ...keys]].map((path) =>
                                  read(item.node, path, item.file, depth),
                              )
                            : [],
                    ),
                );
            }),
        );
        // Two names can export the same texts.
        const places = new Map(
            found.flat(2).map((place) => [[place.path, place.start].join(':'), place]),
        );

        return Array.from(places.values(), (place) => ({ ...place, translation: true }));
    }

    async function read(
        node: Node | null | undefined,
        keys: string[],
        file: SourceFile,
        depth: number,
    ): Promise<TextPlace[]> {
        if (! node || depth > 20) {
            return [];
        }

        async function all(
            nodes: (Node | null | undefined)[],
            rest = keys,
            source = file,
        ): Promise<TextPlace[]> {
            const found = await Promise.all(
                nodes.map((item) => read(item, rest, source, depth + 1)),
            );

            return found.flat();
        }

        const [key, ...rest] = keys;

        switch (node.type) {
            case 'StringLiteral':
            case 'TemplateElement':
                return keys.length ? [] : literalPlaces(node, file);
            case 'TemplateLiteral':
                return node.expressions.length ? [] : all(node.quasis);
            case 'TSAsExpression':
            case 'TSSatisfiesExpression':
            case 'TSNonNullExpression':
                return all([node.expression]);
            case 'ConditionalExpression':
                return all([node.consequent, node.alternate]);
            case 'LogicalExpression':
                return all([node.left, node.right]);
            case 'MemberExpression':
            case 'OptionalMemberExpression': {
                const name =
                    node.computed && node.property.type === 'Identifier'
                        ? undefined
                        : memberName(node.property);

                return all([node.object], [name ?? '*', ...keys]);
            }

            case 'ArrayExpression':
                return all(key === '*' ? node.elements : [node.elements[Number(key)]], rest);
            case 'ObjectExpression': {
                if (! key) {
                    return [];
                }

                const found: Promise<TextPlace[]>[] = [];

                for (const property of node.properties) {
                    if (property.type === 'SpreadElement') {
                        found.push(all([property.argument]));
                    } else if (property.type === 'ObjectProperty') {
                        const name = property.computed ? undefined : memberName(property.key);

                        if (key === '*' || key === name) {
                            found.push(all([property.value], rest));
                        } else if (rest.length && name === keys.join('.')) {
                            found.push(all([property.value], []));
                        }
                    }
                }

                return (await Promise.all(found)).flat();
            }

            case 'Identifier': {
                const found = await define(node.name, node.start!, file);

                return found ? all([found.node], [...found.keys, ...keys], found.file) : [];
            }

            case 'CallExpression':
            case 'OptionalCallExpression': {
                const callee = node.callee;
                const [first] = node.arguments;
                const member = 'property' in callee && 'object' in callee ? callee : undefined;
                const name = memberName(member ? member.property : callee) ?? '';

                if (name === 't' || name === '$t') {
                    const names = await all([first], []);

                    return (
                        await Promise.all(names.map(({ value }) => translations(value, depth + 1)))
                    ).flat();
                }

                if (member && sameList.has(name)) {
                    return all([member.object]);
                }

                if (member && name === 'map') {
                    return all(results(first), rest);
                }

                if (holders.has(name)) {
                    const state = name === 'useState' ? '0' : 'value';

                    return all(
                        isFunction(first) ? results(first) : [first],
                        key === state ? rest : keys,
                    );
                }

                const found =
                    callee.type === 'Identifier'
                        ? await define(callee.name, callee.start!, file)
                        : undefined;

                return found?.node && ! found.keys.length
                    ? all(results(found.node), keys, found.file)
                    : [];
            }

            default:
                return [];
        }
    }

    // Follow a class expression to each string with classes. The arguments of a call and the
    // definition of its function can both have them.
    async function readClasses(
        node: Node | null | undefined,
        file: SourceFile,
        isAlways: boolean,
        depth: number,
    ): Promise<ClassPlace[]> {
        if (! node || depth > 20) {
            return [];
        }

        async function all(
            nodes: (Node | null | undefined)[],
            always = isAlways,
            source = file,
        ): Promise<ClassPlace[]> {
            const found = await Promise.all(
                nodes.map((item) => readClasses(item, source, always, depth + 1)),
            );

            return found.flat();
        }

        function placed(places: TextPlace[], always = isAlways): ClassPlace[] {
            return places
                .filter(({ value }) => value.split(/\s+/).some(isClass))
                .map((place) => ({
                    ...place,
                    // The code in another folder also belongs to other components.
                    isAlways: always && folderOf(file.file) === folderOf(component.file),
                }));
        }

        async function member(
            node: Node,
            keys: string[],
            source: SourceFile,
        ): Promise<ClassPlace[]> {
            const places = await read(node, keys, source, depth);

            return placed(places, isAlways && places.length === 1);
        }

        function returned(fn: Node, source = file): Promise<ClassPlace[]> {
            const nodes = results(fn);

            return all(nodes, isAlways && nodes.length === 1, source);
        }

        switch (node.type) {
            case 'StringLiteral':
                return placed(literalPlaces(node, file));
            case 'TemplateLiteral':
            case 'BinaryExpression': {
                const isPlain = node.type === 'TemplateLiteral' && ! node.expressions.length;
                const parts = isPlain ? node.quasis : textParts(node);

                if (parts[0] === node) {
                    return [];
                }

                const found = parts.map((part, index) => {
                    const isText = /^(?:StringLiteral|TemplateElement)$/.test(part.type);

                    return isText
                        ? placed(wholeClasses(part, file, ! index, index === parts.length - 1))
                        : all([part]);
                });

                return (await Promise.all(found)).flat();
            }

            case 'TSAsExpression':
            case 'TSSatisfiesExpression':
            case 'TSNonNullExpression':
                return all([node.expression]);
            case 'ConditionalExpression':
                return all([node.consequent, node.alternate], false);
            case 'LogicalExpression':
                return all(node.operator === '&&' ? [node.right] : [node.left, node.right], false);
            case 'ArrayExpression':
                return all(node.elements);
            case 'SpreadElement':
                return all([node.argument]);
            case 'ObjectExpression': {
                const found = node.properties.map(async (property) => {
                    if (property.type !== 'ObjectProperty') {
                        return property.type === 'SpreadElement' ? all([property], false) : [];
                    }

                    const places = await all([property.value], false);

                    // A condition has no classes, so the name before it is the class.
                    const isText = property.computed || property.key.type === 'StringLiteral';

                    return places.length || ! isText ? places : all([property.key], false);
                });

                return (await Promise.all(found)).flat();
            }

            case 'MemberExpression':
            case 'OptionalMemberExpression': {
                const places = await member(node, [], file);
                const isState = memberName(node.property) === 'value';

                return ! places.length && isState ? all([node.object]) : places;
            }

            case 'Identifier': {
                const found = await define(node.name, node.start!, file);

                if (! found?.node) {
                    return [];
                }

                return found.keys.length
                    ? member(found.node, found.keys, found.file)
                    : all([found.node], isAlways, found.file);
            }

            case 'CallExpression':
            case 'OptionalCallExpression': {
                const { callee } = node;
                const values = await Promise.all(
                    node.arguments.map((item) => (isFunction(item) ? returned(item) : all([item]))),
                );

                if (callee.type !== 'Identifier') {
                    const owner = 'object' in callee ? await all([callee.object]) : [];

                    return [...owner, ...values.flat()];
                }

                const found = await define(callee.name, callee.start!, file);
                const own = isFunction(found?.node)
                    ? await returned(found.node, found.file)
                    : await all([found?.node], isAlways, found?.file);

                return [...own, ...values.flat()];
            }

            default:
                return [];
        }
    }

    await Promise.all([
        ...expressions.map(async ({ text, node }) => {
            const places = await read(node, [], component, 0);
            const unique = new Map(places.map((place) => [placeAddress(place), place]));
            text.places = [...unique.values()];
        }),
        ...classes.map(async ({ list, node }) => {
            const places = [...list.places, ...(await readClasses(node, component, true, 0))];
            const unique = new Map(places.map((place) => [placeAddress(place), place]));
            list.places = [...unique.values()];
        }),
    ]);
}
