import { parse } from '@babel/parser';

import type { Declaration, Node, TSType, TSTypeElement } from '@babel/types';

type Field = {
    key: string
    kind: 'string' | 'boolean' | 'number'
    initial?: string | number | boolean
    required: boolean
}

// Read only module declarations. Never evaluate project code when listing files.
export function reactComponent(source: string) {
    const { body } = parse(source, { sourceType: 'module', plugins: ['jsx', 'typescript'] }).program;
    const bindings = new Map<string, Node>();
    const types = new Map<string, TSTypeElement[]>();
    const named: string[] = [];
    let primary: Node | undefined;
    function remember(d: Declaration, exported: boolean) {
        if (d.type === 'TSInterfaceDeclaration') types.set(d.id.name, d.body.body);
        if (d.type === 'TSTypeAliasDeclaration' && d.typeAnnotation.type === 'TSTypeLiteral')
            types.set(d.id.name, d.typeAnnotation.members);
        if (d.type === 'VariableDeclaration') {
            for (const item of d.declarations) {
                if (item.id.type !== 'Identifier' || ! item.init) continue;
                bindings.set(item.id.name, item.init);
                if (exported && /^[A-Z]/.test(item.id.name)) named.push(item.id.name);
            }
        }
        if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) {
            bindings.set(d.id.name, d);
            if (exported && /^[A-Z]/.test(d.id.name)) named.push(d.id.name);
        }
    }
    for (const node of body) {
        if (node.type === 'ExportDefaultDeclaration') primary = node.declaration;
        else if (node.type === 'ExportNamedDeclaration' && node.declaration) remember(node.declaration, true);
        else if (node.type === 'FunctionDeclaration' || node.type === 'VariableDeclaration' ||
            node.type === 'TSInterfaceDeclaration' || node.type === 'TSTypeAliasDeclaration') remember(node, false);
    }
    if (! primary && named.length !== 1) return;
    const name = primary ? 'default' : named[0];
    const fn = primary?.type === 'Identifier' ? bindings.get(primary.name) : primary ?? bindings.get(name);
    const props = new Map<string, Field>();
    function describe(type: TSType) {
        const members = type.type === 'TSTypeLiteral' ? type.members
            : type.type === 'TSTypeReference' && type.typeName.type === 'Identifier' ? types.get(type.typeName.name) : [];
        for (const m of members ?? []) {
            if (m.type !== 'TSPropertySignature' || m.computed || m.key.type !== 'Identifier') continue;
            const key = m.key.name;
            const annotation = m.typeAnnotation?.typeAnnotation.type;
            const kind = annotation === 'TSStringKeyword' ? 'string' : annotation === 'TSNumberKeyword' ? 'number'
                : annotation === 'TSBooleanKeyword' ? 'boolean' : undefined;
            if (kind) props.set(key, { key, kind, required: ! m.optional });
        }
    }
    if (fn?.type === 'ArrowFunctionExpression' || fn?.type === 'FunctionDeclaration' || fn?.type === 'FunctionExpression') {
        const param = fn.params[0];
        if (param?.type === 'Identifier' || param?.type === 'ObjectPattern') {
            if (param.typeAnnotation?.type === 'TSTypeAnnotation') describe(param.typeAnnotation.typeAnnotation);
            if (param.type === 'ObjectPattern') for (const p of param.properties) {
                if (p.type !== 'ObjectProperty' || p.computed || p.key.type !== 'Identifier' || p.value.type !== 'AssignmentPattern') continue;
                const right = p.value.right;
                if (right.type !== 'StringLiteral' && right.type !== 'NumericLiteral' && right.type !== 'BooleanLiteral') continue;
                const key = p.key.name;
                const initial = right.value;
                const kind = typeof initial === 'string' ? 'string' : typeof initial === 'number' ? 'number' : 'boolean';
                props.set(key, { key, kind, initial, required: false });
            }
        }
    }
    return { name, fields: [...props.values()].filter(f => ! ['key', 'ref', '__proto__', 'constructor', 'prototype'].includes(f.key)) };
}
