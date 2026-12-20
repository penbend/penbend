import { parse } from '@babel/parser';

import { editableProp } from './patch.ts';

import type { Site } from '../vue/nested.ts';
import type { Declaration, Node, TSType, TSTypeElement } from '@babel/types';

type Field = {
    key: string;
    kind: 'string' | 'boolean' | 'number';
    initial?: string | number | boolean;
    required: boolean;
};

export function primitive(node?: Node | null) {
    if (node?.type === 'StringLiteral' || node?.type === 'NumericLiteral' || node?.type === 'BooleanLiteral')
        return node.value;
    if (node?.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral')
        return - node.argument.value;
}

// Read only module declarations. Never evaluate project code when listing files.
export function inspectReact(source: string, exportName?: string) {
    const { body } = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] }).program;
    const typesByValue = new Map<Node, TSType>();
    const reactNamespaces = new Set(['React']);
    const reactImports = new Map<string, string>();
    const locals = new Map<string, Node>();
    const types = new Map<string, TSTypeElement[]>();
    const named = new Map<string, string>();
    let primary: Node | undefined;
    function remember(d: Declaration, exported: boolean) {
        if (d.type === 'TSInterfaceDeclaration') types.set(d.id.name, d.body.body);
        if (d.type === 'TSTypeAliasDeclaration' && d.typeAnnotation.type === 'TSTypeLiteral')
            types.set(d.id.name, d.typeAnnotation.members);
        if (d.type === 'VariableDeclaration') {
            for (const item of d.declarations) {
                if (item.id.type !== 'Identifier' || ! item.init) continue;
                locals.set(item.id.name, item.init);
                if (item.id.typeAnnotation?.type === 'TSTypeAnnotation')
                    typesByValue.set(item.init, item.id.typeAnnotation.typeAnnotation);
                if (exported && /^[A-Z]/.test(item.id.name)) named.set(item.id.name, item.id.name);
            }
        }
        if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) {
            locals.set(d.id.name, d);
            if (exported && /^[A-Z]/.test(d.id.name)) named.set(d.id.name, d.id.name);
        }
    }
    for (const node of body) {
        if (node.type === 'ImportDeclaration' && node.source.value === 'react') {
            for (const spec of node.specifiers) {
                if (spec.type !== 'ImportSpecifier') reactNamespaces.add(spec.local.name);
                else if (spec.imported.type === 'Identifier')
                    reactImports.set(spec.local.name, spec.imported.name);
            }
        }
        if (node.type === 'ExportDefaultDeclaration') primary = node.declaration;
        else if (node.type === 'ExportNamedDeclaration' && ! node.source && node.exportKind !== 'type') {
            if (node.declaration) remember(node.declaration, true);
            for (const spec of node.specifiers) {
                if (
                    spec.type !== 'ExportSpecifier' ||
                    spec.exportKind === 'type' ||
                    spec.exported.type !== 'Identifier'
                )
                    continue;
                if (spec.exported.name === 'default') primary = spec.local;
                else if (/^[A-Z]/.test(spec.exported.name)) named.set(spec.exported.name, spec.local.name);
            }
        } else if (
            node.type === 'FunctionDeclaration' ||
            node.type === 'VariableDeclaration' ||
            node.type === 'ClassDeclaration' ||
            node.type === 'TSInterfaceDeclaration' ||
            node.type === 'TSTypeAliasDeclaration'
        )
            remember(node, false);
    }
    if (! exportName && ! primary && named.size !== 1) return;
    const name = exportName ?? (primary ? 'default' : [...named.keys()][0]);
    if (name === 'default' ? ! primary : ! named.has(name)) return;
    const props = new Map<string, Field>();
    let fn: Node | undefined = name === 'default' ? primary : locals.get(named.get(name)!);
    // Follow only known React wrappers and local references. An arbitrary HOC
    // can replace or transform the component's props.
    const visited = new Set<Node>();
    while (fn && ! visited.has(fn)) {
        visited.add(fn);
        const annotation = typesByValue.get(fn);
        if (annotation) describe(annotation);
        if (fn.type === 'Identifier') {
            fn = locals.get(fn.name);
            continue;
        }
        if (fn.type !== 'CallExpression') break;
        const callee: Node = fn.callee;
        const wrapper =
            callee.type === 'Identifier'
                ? reactImports.get(callee.name)
                : callee.type === 'MemberExpression' &&
                    ! callee.computed &&
                    callee.object.type === 'Identifier' &&
                    reactNamespaces.has(callee.object.name) &&
                    callee.property.type === 'Identifier'
                  ? callee.property.name
                  : undefined;
        if (wrapper !== 'memo' && wrapper !== 'forwardRef') break;
        if (fn.typeParameters?.type === 'TSTypeParameterInstantiation') {
            const type = fn.typeParameters.params[wrapper === 'forwardRef' ? 1 : 0];
            if (type) describe(type);
        }
        fn = fn.arguments[0];
    }
    const bindings = new Map<string, string>();
    let owner: string | undefined, render: Node | undefined;
    function describe(type: TSType) {
        if (type.type === 'TSTypeReference') {
            const id = type.typeName;
            const key =
                id.type === 'Identifier'
                    ? reactImports.get(id.name)
                    : id.left.type === 'Identifier' && reactNamespaces.has(id.left.name)
                      ? id.right.name
                      : undefined;
            const inner = type.typeParameters?.params[0];
            if (inner && (key === 'PropsWithChildren' || key === 'FC' || key === 'FunctionComponent')) {
                describe(inner);
                return;
            }
        }
        if (type.type === 'TSIntersectionType') {
            type.types.forEach(describe);
            return;
        }
        const members =
            type.type === 'TSTypeLiteral'
                ? type.members
                : type.type === 'TSTypeReference' && type.typeName.type === 'Identifier'
                  ? types.get(type.typeName.name)
                  : [];
        for (const m of members ?? []) {
            if (m.type !== 'TSPropertySignature' || m.computed || m.key.type !== 'Identifier') continue;
            const key = m.key.name;
            const annotation = m.typeAnnotation?.typeAnnotation.type;
            const kind =
                annotation === 'TSStringKeyword'
                    ? 'string'
                    : annotation === 'TSNumberKeyword'
                      ? 'number'
                      : annotation === 'TSBooleanKeyword'
                        ? 'boolean'
                        : undefined;
            if (kind) props.set(key, { key, kind, required: ! m.optional });
        }
    }
    if (
        fn?.type === 'ArrowFunctionExpression' ||
        fn?.type === 'FunctionDeclaration' ||
        fn?.type === 'FunctionExpression'
    ) {
        const param = fn.params[0];
        if (param?.type === 'Identifier' || param?.type === 'ObjectPattern') {
            if (param.typeAnnotation?.type === 'TSTypeAnnotation')
                describe(param.typeAnnotation.typeAnnotation);
            if (param.type === 'Identifier') owner = param.name;
            else
                for (const p of param.properties) {
                    if (p.type !== 'ObjectProperty' || p.computed || p.key.type !== 'Identifier') continue;
                    const key = p.key.name;
                    const local = p.value.type === 'AssignmentPattern' ? p.value.left : p.value;
                    if (local.type === 'Identifier') bindings.set(local.name, key);
                    if (p.value.type !== 'AssignmentPattern') continue;
                    const initial = primitive(p.value.right);
                    if (initial === undefined) continue;
                    const kind =
                        typeof initial === 'string'
                            ? 'string'
                            : typeof initial === 'number'
                              ? 'number'
                              : 'boolean';
                    props.set(key, { key, kind, initial, required: false });
                }
        }
        if (fn.body.type !== 'BlockStatement') render = fn.body;
        else {
            const last = fn.body.body.at(- 1);
            if (last?.type === 'ReturnStatement') render = last.argument ?? undefined;
        }
    }
    function prop(node: Node) {
        if (node.type === 'Identifier') return bindings.get(node.name);
        if (
            node.type === 'MemberExpression' &&
            ! node.computed &&
            node.object.type === 'Identifier' &&
            node.object.name === owner &&
            node.property.type === 'Identifier'
        )
            return node.property.name;
    }
    function outlet(node?: Node): boolean {
        if (node?.type === 'JSXExpressionContainer') return prop(node.expression) === 'children';
        return (node?.type === 'JSXElement' || node?.type === 'JSXFragment') && node.children.some(outlet);
    }
    return {
        name,
        fields: [...props.values()].filter((f) => editableProp(f.key)),
        children: outlet(render),
        body,
        fn,
        render,
        owner,
        bindings,
        prop,
    };
}

export function reactComponent(source: string, exportName?: string) {
    const result = inspectReact(source, exportName);
    if (! result) return;
    const { name, fields, children } = result;
    return { name, fields, children };
}

// Plain JSX has no type metadata. Infer only primitive literals which the
// child explicitly destructures, and never reuse a sibling's inferred type.
export function usageFields(child: NonNullable<ReturnType<typeof inspectReact>>, site: Site, path: string) {
    if (! path.endsWith('.jsx')) return child.fields;
    const keys = new Set(child.bindings.values());
    const fields = [...child.fields];
    for (const [key, kind] of Object.entries(site.jsx?.literals ?? {})) {
        if (keys.has(key) && ! fields.some((f) => f.key === key)) fields.push({ key, kind, required: false });
    }
    return fields;
}
