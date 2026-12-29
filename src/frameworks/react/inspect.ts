import { parse } from '@babel/parser';

import { nodesIn } from '../shared/textPlaces.ts';
import { editableProp } from './patch.ts';

import type { PropSchema } from '../../core/propShape.ts';
import type { Site } from '../shared/nested.ts';
import type {
    ArrowFunctionExpression,
    Declaration,
    FunctionDeclaration,
    FunctionExpression,
    Node,
    Statement,
    TSType,
    TSTypeElement,
} from '@babel/types';

interface Field {
    key: string;
    kind: 'string' | 'boolean' | 'number';
    initial?: string | number | boolean;
    required: boolean;
}

export function primitive(node?: Node | null): string | number | boolean | undefined {
    if (
        node?.type === 'StringLiteral' ||
        node?.type === 'NumericLiteral' ||
        node?.type === 'BooleanLiteral'
    ) {
        return node.value;
    }

    if (
        node?.type === 'UnaryExpression' &&
        node.operator === '-' &&
        node.argument.type === 'NumericLiteral'
    ) {
        return -node.argument.value;
    }
}

// Read only module declarations. Never evaluate project code when listing files.
export interface ReactInspection {
    name: string;
    fields: Field[];
    children: boolean;
    body: Statement[];
    annotations: TSType[];
    fn: Node | undefined;
    render: Node | undefined;
    owner: string | undefined;
    bindings: Map<string, string>;
    // The properties that the code gives a value of its own.
    defaults: Set<string>;
    prop: (node: Node) => string | undefined;
}

interface ReactModule {
    body: Statement[];
    typesByValue: Map<Node, TSType>;
    reactNamespaces: Set<string>;
    reactImports: Map<string, string>;
    locals: Map<string, Node>;
    types: Map<string, TSTypeElement[]>;
    // The names of the exports that can be a component, with their local names.
    named: Map<string, string>;
    primary: Node | undefined;
}

// The value that a function gives back at its end.
export function resultOf({
    body,
}: ArrowFunctionExpression | FunctionExpression | FunctionDeclaration): Node | undefined {
    if (body.type !== 'BlockStatement') {
        return body;
    }

    const last = body.body.at(-1);

    return last?.type === 'ReturnStatement' ? (last.argument ?? undefined) : undefined;
}

function readModule(source: string): ReactModule {
    const { body } = parse(source, {
        sourceType: 'module',
        plugins: ['jsx', 'typescript'],
    }).program;
    const typesByValue = new Map<Node, TSType>();
    const reactNamespaces = new Set(['React']);
    const reactImports = new Map<string, string>();
    const locals = new Map<string, Node>();
    const types = new Map<string, TSTypeElement[]>();
    const named = new Map<string, string>();
    let primary: Node | undefined;

    function remember(declaration: Declaration, exported: boolean): void {
        if (declaration.type === 'TSInterfaceDeclaration') {
            types.set(declaration.id.name, declaration.body.body);
        }

        if (
            declaration.type === 'TSTypeAliasDeclaration' &&
            declaration.typeAnnotation.type === 'TSTypeLiteral'
        ) {
            types.set(declaration.id.name, declaration.typeAnnotation.members);
        }

        if (declaration.type === 'VariableDeclaration') {
            for (const item of declaration.declarations) {
                if (item.id.type !== 'Identifier' || ! item.init) {
                    continue;
                }

                locals.set(item.id.name, item.init);

                if (item.id.typeAnnotation?.type === 'TSTypeAnnotation') {
                    typesByValue.set(item.init, item.id.typeAnnotation.typeAnnotation);
                }

                if (exported && /^[A-Z]/.test(item.id.name)) {
                    named.set(item.id.name, item.id.name);
                }
            }
        }

        if (
            (declaration.type === 'FunctionDeclaration' ||
                declaration.type === 'ClassDeclaration') &&
            declaration.id
        ) {
            locals.set(declaration.id.name, declaration);

            if (exported && /^[A-Z]/.test(declaration.id.name)) {
                named.set(declaration.id.name, declaration.id.name);
            }
        }
    }

    for (const node of body) {
        if (node.type === 'ImportDeclaration' && node.source.value === 'react') {
            for (const spec of node.specifiers) {
                if (spec.type !== 'ImportSpecifier') {
                    reactNamespaces.add(spec.local.name);
                } else if (spec.imported.type === 'Identifier') {
                    reactImports.set(spec.local.name, spec.imported.name);
                }
            }
        }

        if (node.type === 'ExportDefaultDeclaration') {
            primary = node.declaration;
        } else if (
            node.type === 'ExportNamedDeclaration' &&
            ! node.source &&
            node.exportKind !== 'type'
        ) {
            if (node.declaration) {
                remember(node.declaration, true);
            }

            for (const spec of node.specifiers) {
                if (
                    spec.type !== 'ExportSpecifier' ||
                    spec.exportKind === 'type' ||
                    spec.exported.type !== 'Identifier'
                ) {
                    continue;
                }

                if (spec.exported.name === 'default') {
                    primary = spec.local;
                } else if (/^[A-Z]/.test(spec.exported.name)) {
                    named.set(spec.exported.name, spec.local.name);
                }
            }
        } else if (
            node.type === 'FunctionDeclaration' ||
            node.type === 'VariableDeclaration' ||
            node.type === 'ClassDeclaration' ||
            node.type === 'TSInterfaceDeclaration' ||
            node.type === 'TSTypeAliasDeclaration'
        ) {
            remember(node, false);
        }
    }

    return { body, typesByValue, reactNamespaces, reactImports, locals, types, named, primary };
}

function hasMarkup(node: Node | undefined): boolean {
    return (
        !! node &&
        (node.type === 'JSXElement' || node.type === 'JSXFragment' || nodesIn(node).some(hasMarkup))
    );
}

// The components that a file exports, with the main one first. An export with a capital letter can
// also be a context, a constant or another name for a component of a package. Only a component
// with markup has something to show and to change. A file with one export keeps that one.
export function reactComponents(source: string): ReactInspection[] {
    const module = readModule(source);
    const names = [...(module.primary ? ['default'] : []), ...module.named.keys()];
    const found: ReactInspection[] = [];

    for (const name of names) {
        const component = inspect(module, name);
        const isMain = name === 'default' || names.length === 1;

        if (
            component &&
            (isMain || hasMarkup(component.fn)) &&
            ! found.some(({ fn }) => fn && fn === component.fn)
        ) {
            found.push(component);
        }
    }

    return found;
}

export function inspectReact(source: string, exportName?: string): ReactInspection | undefined {
    return exportName ? inspect(readModule(source), exportName) : reactComponents(source)[0];
}

function inspect(module: ReactModule, name: string): ReactInspection | undefined {
    const { body, typesByValue, reactNamespaces, reactImports, locals, types, named, primary } =
        module;

    if (name === 'default' ? ! primary : ! named.has(name)) {
        return;
    }

    const props = new Map<string, Field>();
    const annotations: TSType[] = [];
    let currentNode: Node | undefined = name === 'default' ? primary : locals.get(named.get(name)!);
    // Follow only known React wrappers and local references. An arbitrary HOC
    // can replace or transform the component's props.
    const visited = new Set<Node>();

    while (currentNode && ! visited.has(currentNode)) {
        visited.add(currentNode);
        const annotation = typesByValue.get(currentNode);

        if (annotation) {
            describe(annotation);
        }

        if (currentNode.type === 'Identifier') {
            currentNode = locals.get(currentNode.name);
            continue;
        }

        if (currentNode.type !== 'CallExpression') {
            break;
        }

        const callee: Node = currentNode.callee;
        let wrapper;

        if (callee.type === 'Identifier') {
            wrapper = reactImports.get(callee.name);
        } else if (
            callee.type === 'MemberExpression' &&
            ! callee.computed &&
            callee.object.type === 'Identifier' &&
            reactNamespaces.has(callee.object.name) &&
            callee.property.type === 'Identifier'
        ) {
            wrapper = callee.property.name;
        } else {
            wrapper = undefined;
        }

        if (wrapper !== 'memo' && wrapper !== 'forwardRef') {
            break;
        }

        if (currentNode.typeParameters?.type === 'TSTypeParameterInstantiation') {
            const type = currentNode.typeParameters.params[wrapper === 'forwardRef' ? 1 : 0];

            if (type) {
                describe(type);
            }
        }

        currentNode = currentNode.arguments[0];
    }

    const bindings = new Map<string, string>();
    const defaults = new Set<string>();
    let owner: string | undefined;
    let render: Node | undefined;

    function describe(type: TSType): void {
        if (type.type === 'TSTypeReference') {
            const id = type.typeName;
            let key;

            if (id.type === 'Identifier') {
                key = reactImports.get(id.name);
            } else if (id.left.type === 'Identifier' && reactNamespaces.has(id.left.name)) {
                key = id.right.name;
            } else {
                key = undefined;
            }

            const inner = type.typeParameters?.params[0];

            if (
                inner &&
                (key === 'PropsWithChildren' || key === 'FC' || key === 'FunctionComponent')
            ) {
                describe(inner);

                return;
            }
        }

        if (type.type === 'TSIntersectionType') {
            type.types.forEach(describe);

            return;
        }

        annotations.push(type);
        let members: TSTypeElement[] | undefined;

        if (type.type === 'TSTypeLiteral') {
            members = type.members;
        } else if (type.type === 'TSTypeReference' && type.typeName.type === 'Identifier') {
            members = types.get(type.typeName.name);
        } else {
            members = [];
        }

        for (const member of members ?? []) {
            if (
                member.type !== 'TSPropertySignature' ||
                member.computed ||
                member.key.type !== 'Identifier'
            ) {
                continue;
            }

            const key = member.key.name;
            const annotation = member.typeAnnotation?.typeAnnotation.type;
            let kind: Field['kind'] | undefined;

            if (annotation === 'TSStringKeyword') {
                kind = 'string';
            } else if (annotation === 'TSNumberKeyword') {
                kind = 'number';
            } else if (annotation === 'TSBooleanKeyword') {
                kind = 'boolean';
            } else {
                kind = undefined;
            }

            if (kind) {
                props.set(key, { key, kind, required: ! member.optional });
            }
        }
    }

    if (
        currentNode?.type === 'ArrowFunctionExpression' ||
        currentNode?.type === 'FunctionDeclaration' ||
        currentNode?.type === 'FunctionExpression'
    ) {
        const param = currentNode.params[0];

        if (param?.type === 'Identifier' || param?.type === 'ObjectPattern') {
            if (param.typeAnnotation?.type === 'TSTypeAnnotation') {
                describe(param.typeAnnotation.typeAnnotation);
            }

            if (param.type === 'Identifier') {
                owner = param.name;
            } else {
                for (const currentProperty of param.properties) {
                    if (
                        currentProperty.type !== 'ObjectProperty' ||
                        currentProperty.computed ||
                        currentProperty.key.type !== 'Identifier'
                    ) {
                        continue;
                    }

                    const key = currentProperty.key.name;
                    const local =
                        currentProperty.value.type === 'AssignmentPattern'
                            ? currentProperty.value.left
                            : currentProperty.value;

                    if (local.type === 'Identifier') {
                        bindings.set(local.name, key);
                    }

                    if (currentProperty.value.type !== 'AssignmentPattern') {
                        continue;
                    }

                    defaults.add(key);

                    const initial = primitive(currentProperty.value.right);

                    if (initial === undefined) {
                        continue;
                    }

                    let kind: Field['kind'] | undefined;

                    if (typeof initial === 'string') {
                        kind = 'string';
                    } else if (typeof initial === 'number') {
                        kind = 'number';
                    } else {
                        kind = 'boolean';
                    }

                    props.set(key, { key, kind, initial, required: false });
                }
            }
        }

        render = resultOf(currentNode);
    }

    function prop(node: Node): string | undefined {
        if (node.type === 'Identifier') {
            return bindings.get(node.name);
        }

        if (
            node.type === 'MemberExpression' &&
            ! node.computed &&
            node.object.type === 'Identifier' &&
            node.object.name === owner &&
            node.property.type === 'Identifier'
        ) {
            return node.property.name;
        }
    }

    function outlet(node?: Node): boolean {
        if (node?.type === 'JSXExpressionContainer') {
            return prop(node.expression) === 'children';
        }

        return (
            (node?.type === 'JSXElement' || node?.type === 'JSXFragment') &&
            node.children.some(outlet)
        );
    }

    return {
        name,
        fields: [...props.values()].filter((field) => editableProp(field.key)),
        children: outlet(render),
        body,
        annotations,
        fn: currentNode,
        render,
        owner,
        bindings,
        defaults,
        prop,
    };
}

export function reactComponent(
    source: string,
    exportName?: string,
): { name: string; fields: Field[]; children: boolean } | undefined {
    const result = inspectReact(source, exportName);

    if (! result) {
        return;
    }

    const { name, fields, children } = result;

    return { name, fields, children };
}

// The properties that a component cannot do without, with their kinds. Plain JSX has no types, so
// there each property without a default can be one.
export function neededProps(
    { bindings, defaults }: Pick<ReactInspection, 'bindings' | 'defaults'>,
    schema: PropSchema = {},
): [string, string][] {
    const needed = new Map<string, string>();

    for (const [key, { kind, required }] of Object.entries(schema)) {
        if (required) {
            needed.set(key, kind);
        }
    }

    if (! Object.keys(schema).length) {
        for (const key of bindings.values()) {
            if (! defaults.has(key)) {
                needed.set(key, 'unknown');
            }
        }
    }

    needed.delete('children');

    return [...needed];
}

// Plain JSX has no type metadata. Infer only primitive literals which the
// child explicitly destructures, and never reuse a sibling's inferred type.
export function usageFields(
    child: NonNullable<ReturnType<typeof inspectReact>>,
    site: Site,
    path: string,
): Field[] {
    if (! path.endsWith('.jsx')) {
        // Include imported prop types so the iframe can report explicit caller values.
        const fields = new Map(child.fields.map((field) => [field.key, field]));

        for (const [key, field] of Object.entries(site.schema ?? {})) {
            const { kind, required } = field;

            if (kind === 'string' || kind === 'boolean' || kind === 'number') {
                fields.set(key, { ...fields.get(key), key, kind, required });
            }
        }

        return [...fields.values()];
    }

    const keys = new Set(child.bindings.values());
    const fields = [...child.fields];

    for (const [key, kind] of Object.entries(site.jsx?.literals ?? {})) {
        if (keys.has(key) && ! fields.some((field) => field.key === key)) {
            fields.push({ key, kind, required: false });
        }
    }

    return fields;
}

// Only a component that a person can choose from the file can open.
export function selectable(source: string, { name, fn }: ReactInspection): boolean {
    return reactComponents(source).some(
        (component) =>
            component.name === name || (fn?.start != null && component.fn?.start === fn.start),
    );
}
