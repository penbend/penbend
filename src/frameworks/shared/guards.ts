import { editableFiles } from './filters.ts';

import type { Project } from './project.ts';
import type { Plugin } from 'vite';

interface Node {
    type: string;
    start: number;
    end: number;
}

type Fields = Node & Record<string, unknown>;

// The functions of a framework work without the application.
const frameworks = /^(vue|react|react-dom)(\/|$)|^@vue\//;
// The functions that React code uses to show a component.
const isElement = /^(jsxs?|jsxDEV|createElement)$/;
// The functions that Penbend itself puts in the code.
const isPenbend = /^(\$canvas|useCanvasDraft$)/;
// These always have a value.
const present =
    /^(ThisExpression|Super|MetaProperty|Literal|TemplateLiteral|(Array|Object|Function|ArrowFunction|Class)Expression)$/;
const known = new Set([
    ...['window', 'document', 'console', 'globalThis', 'Object', 'Array', 'Math', 'JSON'],
    // The names that a compiled Vue template uses for its own values.
    ...['_ctx', '_cache', '$props', '$setup', '__props'],
]);

// What a missing value becomes.
type Empty = 'object' | 'list';

function isNode(value: unknown): value is Fields {
    return typeof (value as Node | null)?.type === 'string';
}

// A build reads every node of the project here, so this makes no other lists.
function childrenOf(node: Fields): Fields[] {
    const children: Fields[] = [];

    for (const key in node) {
        const value = node[key];

        if (Array.isArray(value)) {
            for (const item of value) {
                if (isNode(item)) {
                    children.push(item);
                }
            }
        } else if (isNode(value)) {
            children.push(value);
        }
    }

    return children;
}

function isFunction({ type }: Node): boolean {
    return /Function(Expression|Declaration)$/.test(type);
}

function has(node: Fields, test: (node: Fields) => boolean): boolean {
    return test(node) || childrenOf(node).some((child) => ! isFunction(child) && has(child, test));
}

function nameOf(node: Fields): string {
    const { name } = node.type === 'MemberExpression' ? (node.property as Fields) : node;

    return typeof name === 'string' ? name : '';
}

// A person knows user.value and userRef.current by the name in front.
function labelOf(node: Fields): string {
    if (node.type === 'MemberExpression' && /^(value|current)$/.test(nameOf(node))) {
        return labelOf(node.object as Fields);
    }

    return node.type === 'CallExpression' ? labelOf(node.callee as Fields) : nameOf(node);
}

function emptyValue(empty: Empty, node?: Fields): string {
    const name = node ? labelOf(node) : '';

    return `window.$canvasOr(${JSON.stringify(name)}${empty === 'list' ? ',[]' : ''})`;
}

// Such as import.meta.env.MODE and process.env.NODE_ENV. The build fills in these values.
function isBuildValue(node: Fields): boolean {
    return (
        node.type === 'MetaProperty' ||
        (node.type === 'MemberExpression' &&
            (isBuildValue(node.object as Fields) ||
                (nameOf(node) === 'env' && nameOf(node.object as Fields) === 'process')))
    );
}

// Each local name of a function of the framework, with the name that the framework gives it.
function frameworkNames(body: Fields[]): Map<string, string> {
    const names = new Map<string, string>();

    for (const { type, source, specifiers } of body) {
        const from = type === 'ImportDeclaration' && (source as Fields).value;

        if (typeof from === 'string' && frameworks.test(from)) {
            for (const { local, imported } of specifiers as Fields[]) {
                const name = nameOf(local as Fields);
                names.set(name, imported ? nameOf(imported as Fields) : name);
            }
        }
    }

    return names;
}

// Let the project's own code do nothing with a value that is missing: user.name becomes
// (user ?? nothing).name. The runtime in missing.js decides when a value can be missing.
export function guardCode(code: string, program: readonly Node[]): string | undefined {
    const body = program as Fields[];
    const framework = frameworkNames(body);
    const added: { at: number; text: string; to: number }[] = [];

    function add(at: number, text: string, to = at): void {
        added.push({ at, text, to });
    }

    function around(node: Fields, before: string, after: string): void {
        add(node.start, before);
        visit(node);
        add(node.end, after);
    }

    function visitOthers(node: Fields, done: unknown): void {
        childrenOf(node)
            .filter((child) => child !== done)
            .forEach(visit);
    }

    function visitOr(node: Fields, empty: Empty = 'object'): void {
        const name = nameOf(node);
        const isPresent =
            present.test(node.type) ||
            isBuildValue(node) ||
            (node.type === 'Identifier' && (known.has(name) || framework.has(name)));

        if (isPresent) {
            visit(node);
        } else {
            around(node, '((', `)??${emptyValue(empty, node)})`);
        }
    }

    // A pattern inside another one, such as { name } in { user: { name } }.
    function visitPattern(node: Fields): void {
        visit(node);

        if (node.type === 'ObjectPattern' || node.type === 'ArrayPattern') {
            add(node.end, '=' + emptyValue(node.type === 'ArrayPattern' ? 'list' : 'object'));
        }
    }

    function visitCall(node: Fields): void {
        const callee = node.callee as Fields;
        const name = nameOf(callee);
        const object = callee.object as Fields;
        const isOwn =
            callee.type === 'MemberExpression'
                ? framework.has(nameOf(object))
                : framework.has(name);

        if (isOwn && isElement.test(framework.get(name) ?? name)) {
            const [type, ...others] = node.arguments as Fields[];
            visit(callee);

            if (! type || type.type === 'Literal') {
                visitOthers(node, callee);
            } else {
                around(type, 'window.$canvasType((', `),${JSON.stringify(nameOf(type))})`);
                others.forEach(visit);
            }
        } else if (isOwn || isPenbend.test(name) || isBuildValue(callee)) {
            visitOthers(node, undefined);
        } else if (callee.type === 'MemberExpression' && object.type !== 'Super') {
            around(object, 'window.$canvasOf((', '))');
            visitOthers(callee, object);
            visitOthers(node, callee);
        } else if (
            callee.type === 'Identifier' ||
            /^(Call|Sequence|Conditional|Logical)Expression$/.test(callee.type)
        ) {
            around(callee, 'window.$canvasDo((', `),${JSON.stringify(name)})`);
            visitOthers(node, callee);
        } else {
            visitOthers(node, undefined);
        }
    }

    // Keep user?.address.street as it is, and only look inside its arguments.
    function visitLinks(node: Fields): void {
        const from = (node.type === 'CallExpression' ? node.callee : node.object) as Fields;

        if (/^(Call|Member)Expression$/.test(node.type)) {
            visitLinks(from);
            visitOthers(node, from);
        } else {
            visit(node);
        }
    }

    function visitInside(node: Fields): void {
        const { left, right, id, init, object, callee, value, elements } = node as Record<
            string,
            Fields
        >;
        const [to, from] = node.type === 'VariableDeclarator' ? [id, init] : [left, right];

        switch (node.type) {
            case 'ChainExpression':
            case 'NewExpression': {
                // A function around this cannot wait for a promise.
                const waits = has(node, ({ type }) => /^(Await|Yield)Expression$/.test(type));
                add(node.start, waits ? '' : 'window.$canvasTry(()=>');

                if (node.type === 'ChainExpression') {
                    visitLinks(node.expression as Fields);
                } else {
                    visitOthers(node, callee);
                }

                add(node.end, waits ? '' : ')');
                break;
            }

            case 'MemberExpression':
                if (! isBuildValue(node)) {
                    visitOr(object);
                    visitOthers(node, object);
                }

                break;
            case 'CallExpression':
                visitCall(node);
                break;
            case 'VariableDeclarator':
            case 'AssignmentExpression':
                visit(to);

                if (from && /Pattern$/.test(to.type)) {
                    visitOr(from, to.type === 'ArrayPattern' ? 'list' : 'object');
                } else if (from) {
                    visit(from);
                }

                break;
            case 'Property':
                visitOthers(node, value);
                visitPattern(value);
                break;
            case 'ArrayPattern':
                (elements as unknown as (Fields | null)[]).forEach(
                    (item) => item && visitPattern(item),
                );
                break;
            case 'ThrowStatement': {
                const error = node.argument as Fields;

                if (isLooping) {
                    visit(error);
                } else {
                    // This takes the place of the word throw.
                    add(node.start, 'window.$canvasThrow((', error.start);
                    visit(error);
                    add(error.end, '));', node.end);
                }

                break;
            }

            case 'TaggedTemplateExpression':
                visit(node.tag as Fields);
                childrenOf(node.quasi as Fields).forEach(visit);
                break;
            case 'TemplateLiteral':
                for (const part of node.expressions as Fields[]) {
                    around(part, 'window.$canvasPart((', '))');
                }

                break;
            case 'SpreadElement':
                visitOr(node.argument as Fields, 'list');
                break;
            case 'ForOfStatement':
                visitOr(right, 'list');
                visitOthers(node, right);
                break;
            case 'BinaryExpression':
                visit(left);

                if (node.operator === 'in') {
                    visitOr(right);
                } else {
                    visit(right);
                }

                break;
            default:
                // A default for a parameter would change the length of the function, and Vue reads that.
                visitOthers(node, undefined);
        }
    }

    function visitList(node: Fields): void {
        const list = (node.type === 'SwitchCase' ? node.consequent : node.body) as Fields[];

        for (const item of list) {
            // A file without semicolons must not join a line to the one before it.
            if (item.type === 'ExpressionStatement' && ! item.directive) {
                add(item.start, ';');
            }

            visit(item);
        }
    }

    // Code outside a function runs one time, before a component can fail.
    let isInside = false;
    // A loop can need an error to stop.
    let isLooping = false;

    function visit(node: Fields): void {
        const before = { isInside, isLooping };
        isInside ||= isFunction(node);
        isLooping = ! isFunction(node) && (isLooping || /^(For|While|DoWhile)/.test(node.type));

        if (! isInside) {
            visitOthers(node, undefined);
        } else if (node.type === 'TryStatement' && node.handler) {
            // The project decides what happens after an error here.
            visitOthers(node, node.block);
        } else if (/^(BlockStatement|StaticBlock|SwitchCase)$/.test(node.type)) {
            if (node.test) {
                visit(node.test as Fields);
            }

            visitList(node);
        } else {
            visitInside(node);
        }

        ({ isInside, isLooping } = before);
    }

    body.forEach(visit);

    if (! added.length) {
        return;
    }

    let result = '';
    let last = 0;

    // Parts for the same place stay in the order of the code.
    for (const { at, text, to } of added.sort((first, second) => first.at - second.at)) {
        result += code.slice(last, at) + text;
        last = to;
    }

    return result + code.slice(last);
}

export function guardMissing(project: Project): Plugin {
    return {
        name: 'penbend-guards',
        enforce: 'post',
        transform: {
            filter: editableFiles(project, /^[^\0]+\.(vue|[cm]?[jt]sx?)(\?(?!.*\btype=style)|$)/),
            async handler(code): Promise<string | undefined> {
                // An earlier build already did this.
                if (/\bwindow\.\$canvas(Parts\b|(Or|Of|Do|Try|Part|Type|Throw)\()/.test(code)) {
                    return;
                }

                const { parseAst } = await import('vite');

                return guardCode(code, parseAst(code).body);
            },
        },
    };
}
