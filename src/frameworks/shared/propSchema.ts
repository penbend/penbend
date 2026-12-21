import { parse } from '@babel/parser';

import { accepts, type PropSchema, type PropShape, safeKey } from '../../core/propShape.ts';
import { inspectReact } from '../react/inspect.ts';
import { editableProp } from '../react/patch.ts';
import { declaredProps, editableVueProp, vueDeclaration } from '../vue/props.ts';
import { literalValue } from './literal.ts';

import type { Node, Statement, TSType, TSTypeElement } from '@babel/types';

interface Module {
    file: string;
    body: Statement[];
}

interface TypeSource {
    source: string;
    file: string;
}

type Load = (specifier: string, importer: string) => Promise<TypeSource | undefined>;

const unknown: PropShape = { kind: 'unknown', required: true };

// Resolve only the types used by the selected component. Never evaluate imports
// or traverse package declarations to guess a runtime value.
function resolver(
    load: Load,
): (type: TSType | undefined, scope: Module, depth?: number) => Promise<PropShape> {
    const modules = new Map<string, Module>();
    let budget = 500;

    async function imported(specifier: string, from: Module): Promise<Module | undefined> {
        const key = from.file + '\0' + specifier;

        if (modules.has(key)) {
            return modules.get(key);
        }

        if (modules.size >= 32) {
            return;
        }

        try {
            const result = await load(specifier, from.file);

            if (result && result.source.length <= 500000) {
                const { body } = parse(result.source, {
                    sourceType: 'module',
                    plugins: ['typescript', 'jsx'],
                }).program;
                const current = { file: result.file, body };
                modules.set(key, current);

                return current;
            }
        } catch {
            // Unavailable modules leave the associated field read-only.
        }
    }

    async function members(
        list: TSTypeElement[],
        scope: Module,
        depth: number,
    ): Promise<PropShape> {
        const fields: PropSchema = {};

        for (const member of list) {
            if (
                member.type !== 'TSPropertySignature' ||
                member.computed ||
                member.key.type !== 'Identifier' ||
                ! safeKey(member.key.name)
            ) {
                continue;
            }

            const field = await shape(member.typeAnnotation?.typeAnnotation, scope, depth + 1);
            fields[member.key.name] = { ...field, required: ! member.optional };
        }

        return { kind: 'object', members: fields, required: true };
    }

    async function reference(
        name: string,
        scope: Module,
        depth: number,
        exported = false,
    ): Promise<PropShape> {
        if (depth > 14 || --budget < 0) {
            return unknown;
        }

        const stars: string[] = [];

        for (const statement of scope.body) {
            if (statement.type === 'ExportAllDeclaration') {
                stars.push(statement.source.value);
            }

            if (statement.type === 'ImportDeclaration' && ! exported) {
                for (const spec of statement.specifiers) {
                    if (
                        spec.local.name === name &&
                        spec.type === 'ImportSpecifier' &&
                        spec.imported.type === 'Identifier'
                    ) {
                        const parent = await imported(statement.source.value, scope);

                        return parent
                            ? reference(spec.imported.name, parent, depth + 1, true)
                            : unknown;
                    }
                }
            }

            if (statement.type === 'ExportNamedDeclaration' && exported) {
                for (const spec of statement.specifiers) {
                    if (
                        spec.type === 'ExportSpecifier' &&
                        spec.exported.type === 'Identifier' &&
                        spec.exported.name === name
                    ) {
                        const parent = statement.source
                            ? await imported(statement.source.value, scope)
                            : scope;

                        return parent
                            ? reference(spec.local.name, parent, depth + 1, !! statement.source)
                            : unknown;
                    }
                }
            }

            if (exported && statement.type !== 'ExportNamedDeclaration') {
                continue;
            }

            const declaration =
                statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;

            if (declaration?.type === 'TSTypeAliasDeclaration' && declaration.id.name === name) {
                return shape(declaration.typeAnnotation, scope, depth + 1);
            }

            if (declaration?.type === 'TSInterfaceDeclaration' && declaration.id.name === name) {
                const merged: PropSchema = {};

                for (const base of declaration.extends ?? []) {
                    if (base.expression.type === 'Identifier') {
                        const parent = await reference(base.expression.name, scope, depth + 1);
                        Object.assign(merged, parent.members);
                    }
                }

                const own = await members(declaration.body.body, scope, depth);

                return { ...own, members: { ...merged, ...own.members } };
            }
        }

        if (exported && stars.length === 1) {
            const parent = await imported(stars[0], scope);

            if (parent) {
                return reference(name, parent, depth + 1, true);
            }
        }

        return unknown;
    }

    async function shape(type: TSType | undefined, scope: Module, depth = 0): Promise<PropShape> {
        if (! type || depth > 14 || --budget < 0) {
            return unknown;
        }

        switch (type.type) {
            case 'TSNumberKeyword':
                return { kind: 'number', required: true };
            case 'TSBooleanKeyword':
                return { kind: 'boolean', required: true };
            case 'TSStringKeyword':
                return { kind: 'string', required: true };
            case 'TSTypeLiteral':
                return members(type.members, scope, depth);
            case 'TSParenthesizedType':
                return shape(type.typeAnnotation, scope, depth + 1);
            case 'TSArrayType':
                return {
                    kind: 'array',
                    required: true,
                    item: await shape(type.elementType, scope, depth + 1),
                };
            case 'TSTypeReference':
                if (type.typeName.type === 'Identifier') {
                    const name = type.typeName.name;

                    if (name === 'Array' || name === 'ReadonlyArray') {
                        return {
                            kind: 'array',
                            required: true,
                            item: await shape(type.typeParameters?.params[0], scope, depth + 1),
                        };
                    }

                    return reference(name, scope, depth + 1);
                }

                break;
            case 'TSIntersectionType': {
                const merged: PropSchema = {};

                for (const part of type.types) {
                    Object.assign(merged, (await shape(part, scope, depth + 1)).members);
                }

                return { kind: 'object', required: true, members: merged };
            }

            case 'TSUnionType': {
                const variants = type.types.filter((item) => item.type !== 'TSUndefinedKeyword');

                if (variants.length === 1 && variants[0].type !== 'TSLiteralType') {
                    return shape(variants[0], scope, depth + 1);
                }

                const options: string[] = [];
                let kind: 'string' | 'number' | undefined;

                for (const option of variants) {
                    const value =
                        option.type === 'TSLiteralType' ? literalValue(option.literal) : undefined;

                    if (typeof value !== 'string' && typeof value !== 'number') {
                        return unknown;
                    }

                    if (kind && typeof value !== kind) {
                        return unknown;
                    }

                    kind = typeof value === 'string' ? 'string' : 'number';
                    options.push(String(value));
                }

                if (kind && options.length <= 40) {
                    return { kind, required: true, options };
                }
            }
        }

        return unknown;
    }

    return shape;
}

export async function readPropSchema(
    source: string,
    file: string,
    load: Load,
    exportName?: string,
): Promise<PropSchema> {
    const resolve = resolver(load);
    const schema: PropSchema = {};
    const defaults = new Map<string, Node>();

    if (file.endsWith('.vue')) {
        const declaration = vueDeclaration(source);

        if (declaration.annotation) {
            const result = await resolve(declaration.annotation, { file, body: declaration.body });

            for (const [name, field] of Object.entries(result.members ?? {})) {
                if (editableVueProp(name)) {
                    schema[name] = field;
                }
            }
        } else {
            const required: string[] = [];

            for (const [key, kind] of Object.entries(declaredProps(source, required, file))) {
                schema[key] = { kind, required: required.includes(key) };
            }
        }

        for (const [key, value] of declaration.defaults) {
            defaults.set(key, value);
        }
    } else {
        const component = inspectReact(source, exportName);

        if (! component) {
            return schema;
        }

        for (const annotation of component.annotations) {
            const result = await resolve(annotation, { file, body: component.body });

            for (const [name, field] of Object.entries(result.members ?? {})) {
                if (editableProp(name)) {
                    schema[name] = field;
                }
            }
        }

        const fn = component.fn;
        const param = fn && 'params' in fn ? fn.params[0] : undefined;

        if (param?.type === 'ObjectPattern') {
            for (const member of param.properties) {
                if (
                    member.type === 'ObjectProperty' &&
                    ! member.computed &&
                    member.key.type === 'Identifier' &&
                    member.value.type === 'AssignmentPattern'
                ) {
                    defaults.set(member.key.name, member.value.right);
                }
            }
        }

        for (const field of component.fields) {
            schema[field.key] ??= { kind: field.kind, required: field.required };
        }
    }

    for (const [key, node] of defaults) {
        const field = schema[key];

        if (! Object.hasOwn(schema, key)) {
            continue;
        }

        field.required = false;
        const value = literalValue(node);

        if (accepts(field, value)) {
            field.initial = value;
        }
    }

    return schema;
}
