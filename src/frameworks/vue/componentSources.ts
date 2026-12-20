import { parse } from '@vue/compiler-sfc';

import {
    componentFile,
    linkedSource,
    type Project,
    sourceLocation,
    sourcePath,
} from '../shared/project.ts';
import { canPreview } from '../shared/scan.ts';
import { type Binding, bindings, readStartupFile, statements } from '../shared/setup.ts';

import type { Statement } from '@babel/types';
import type { TemplateChildNode } from '@vue/compiler-dom';

type Resolver = (specifier: string, importer: string) => Promise<string | undefined>;

function exportedBinding(body: Statement[], name: string): Binding | undefined {
    const imports = bindings(body);

    for (const statement of body) {
        if (
            statement.type === 'ExportDefaultDeclaration' &&
            name === 'default' &&
            statement.declaration.type === 'Identifier'
        ) {
            return imports.get(statement.declaration.name);
        }

        if (statement.type !== 'ExportNamedDeclaration' || statement.exportKind === 'type') {
            continue;
        }

        for (const item of statement.specifiers) {
            if (
                item.type !== 'ExportSpecifier' ||
                item.exportKind === 'type' ||
                item.exported.type !== 'Identifier' ||
                item.exported.name !== name
            ) {
                continue;
            }

            if (statement.source) {
                return { source: statement.source.value, name: item.local.name };
            }

            return imports.get(item.local.name);
        }
    }
}

async function resolveVue(
    project: Project,
    resolve: Resolver,
    importer: string,
    binding: Binding,
): Promise<string | undefined> {
    const visited = new Set<string>();

    for (let depth = 0; depth < 12; depth++) {
        const file = await resolve(binding.source, importer);

        if (! file || visited.has(file)) {
            return;
        }

        visited.add(file);
        const path = sourcePath(project, file);

        if (! canPreview(path)) {
            return;
        }

        if (path.endsWith('.vue')) {
            if (binding.name === 'default' && (await componentFile(project, path)) === file) {
                return file;
            }

            return;
        }

        if (! /\.[jt]sx?$/.test(path)) {
            return;
        }

        const location = sourceLocation(project, path);
        const source = await readStartupFile(location.root, location.path);
        const next = source && exportedBinding(statements(source), binding.name);

        if (! next) {
            return;
        }

        importer = file;
        binding = next;
    }
}

function tagName(tag: string): string {
    return tag.replace(/(?:^|-)(\w)/g, (_, letter: string) => letter.toUpperCase());
}

function componentNames(nodes: TemplateChildNode[], names: Set<string>): void {
    for (const node of nodes) {
        if (node.type !== 1) {
            continue;
        }

        if (node.tagType === 1) {
            names.add(tagName(node.tag));
        }

        componentNames(node.children, names);
    }
}

// Only instrument verified Vue exports. A named import may also be a composable,
// a functional icon or a plugin that cannot safely receive canvas refs.
export async function vueImports(
    project: Project,
    source: string,
    file: string,
    resolve: Resolver,
): Promise<Map<string, string>> {
    const { scriptSetup, template } = parse(source).descriptor;
    const files = new Map<string, string>();

    if (! scriptSetup || ! template?.ast) {
        return files;
    }

    const names = new Set<string>();
    componentNames(template.ast.children, names);

    for (const [name, binding] of bindings(statements(scriptSetup.content))) {
        if (! names.has(name) || binding.source.endsWith('.vue')) {
            continue;
        }

        try {
            const target = await resolveVue(project, resolve, file, binding);

            if (target) {
                files.set(name, target);
            }
        } catch {
            // Vite may render a module even when its source is outside the connection.
        }
    }

    return files;
}

// A bare import-only wrapper has no editable content of its own. Preserve
// wrappers with any props, slots, setup logic or styles as distinct definitions.
export async function linkedDefinition(
    project: Project,
    source: string,
    file: string,
    resolve: Resolver,
): Promise<string | undefined> {
    if (! project.links?.length) {
        return;
    }

    const { scriptSetup, script, template, styles, customBlocks } = parse(source).descriptor;
    const nodes = template?.ast?.children;

    if (! scriptSetup || script || styles.length || customBlocks.length || nodes?.length !== 1) {
        return;
    }

    const node = nodes[0];

    if (node.type !== 1 || node.tagType !== 1 || node.props.length || node.children.length) {
        return;
    }

    const body = statements(scriptSetup.content);
    const binding = bindings(body).get(tagName(node.tag));

    if (
        ! binding ||
        body.length !== 1 ||
        body[0].type !== 'ImportDeclaration' ||
        body[0].specifiers.length !== 1
    ) {
        return;
    }

    const target = await resolveVue(project, resolve, file, binding);

    if (target) {
        const path = sourcePath(project, target);

        if (linkedSource(project, path)) {
            return path;
        }
    }
}
