import { type SiteText, textPlace, type TextPlace } from './texts.ts';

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

export interface Instrumented {
    entry: EntrySource;
    code: string;
    imports: Map<string, string>;
    // The parts of the texts that need a search for their place in the code.
    expressions: TextExpression[];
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

// Follow each expression to the fixed texts that it can show. This never runs
// project code, so a text without a fixed place gets no places.
export async function findPlaces(
    { entry, expressions, bindings, markup }: Instrumented,
    file: string,
    files?: TextFiles,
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
                const messages = await exported('default', file);

                return messages
                    ? [
                          ...(await read(messages.node, keys, messages.file, depth)),
                          ...(await read(messages.node, ['*', ...keys], messages.file, depth)),
                      ]
                    : [];
            }),
        );

        return found.flat().map((place) => ({ ...place, translation: true }));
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

    await Promise.all(
        expressions.map(async ({ text, node }) => {
            const places = await read(node, [], component, 0);
            const unique = new Map(places.map((place) => [place.path + ':' + place.start, place]));
            text.places = [...unique.values()];
        }),
    );
}
