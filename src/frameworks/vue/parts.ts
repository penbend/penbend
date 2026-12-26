import { isAbsolute } from 'node:path';

import { parse } from '@vue/compiler-sfc';

import { editableFiles } from '../shared/filters.ts';
import { type Project, sourcePath } from '../shared/project.ts';
import { canPreview } from '../shared/scan.ts';

import type { Plugin } from 'vite';

type Parse = (typeof import('vite'))['parseAst'];

interface Scope {
    // The statements that give the module its imports, from a register instead of from files.
    code: string;
    entries: string;
}

const register = 'window.$canvasParts';

function name(node: { type: string; name?: string; value?: unknown }): string {
    return node.type === 'Identifier' ? node.name! : String(node.value);
}

// Read the imports of a compiled component. A new version of the component gets the same modules.
function readModule(
    code: string,
    parseAst: Parse,
): { body: string; component: string; around: string[]; scope: Scope } | undefined {
    const { body } = parseAst(code);
    const entries = new Map<string, string[]>();
    const uses: string[] = [];
    let component: string | undefined;
    let around = ['', ''];
    let result = '';
    let end = 0;

    for (const node of body) {
        const isImport = node.type === 'ImportDeclaration';

        // The script of the component is a module of its own, and stays the same.
        if (
            node.type === 'ExportAllDeclaration' &&
            node.source.value.includes('?vue&type=script')
        ) {
            result += code.slice(end, node.start);
            end = node.end;
            continue;
        }

        if (! isImport && ! node.type.startsWith('Export')) {
            continue;
        }

        result += code.slice(end, node.start);
        end = node.end;

        if (isImport) {
            const source = JSON.stringify(node.source.value);

            for (const item of node.specifiers) {
                const local = item.local.name;
                let key = 'default';

                if (item.type === 'ImportSpecifier') {
                    key = name(item.imported);
                } else if (item.type === 'ImportNamespaceSpecifier') {
                    key = '*';
                }

                entries.set(source, [
                    ...(entries.get(source) ?? []),
                    JSON.stringify(key) + ':' + local,
                ]);
                uses.push(`const ${local}=$use(${source},${JSON.stringify(key)});`);
            }
        } else if (node.type === 'ExportDefaultDeclaration' && component === undefined) {
            // Keep a comment that lets the bundle drop the component.
            component = code
                .slice(node.start, node.declaration.end)
                .replace(/^export\s+default\s*/, '');
            around = [code.slice(0, node.start), code.slice(node.end)];
        } else {
            return;
        }
    }

    if (component === undefined) {
        return;
    }

    return {
        body: result + code.slice(end),
        component,
        around,
        scope: {
            code: uses.join('\n'),
            entries: Array.from(
                entries,
                ([source, items]) => source + ':{' + [...new Set(items)].join(',') + '}',
            ).join(','),
        },
    };
}

// Keep each component of a page with its imports, so that a later version can take its place.
export function registerParts(project: Project, parts: Set<string>): Plugin {
    return {
        name: 'penbend-parts',
        enforce: 'post',
        transform: {
            filter: editableFiles(project, /\.vue$/),
            async handler(code, id): Promise<string | undefined> {
                const path = isAbsolute(id) ? sourcePath(project, id) : '';

                if (! path.endsWith('.vue') || ! canPreview(path)) {
                    return;
                }

                // An earlier build already did this.
                if (code.includes('$canvasRegister')) {
                    parts.add(path);

                    return;
                }

                const { parseAst } = await import('vite');
                const module = readModule(code, parseAst);

                if (! module) {
                    return;
                }

                parts.add(path);

                // Without the mark, a bundle would keep components that no page uses.
                const [before, after] = module.around;

                return [
                    before,
                    `const $canvasRegister=(component,scope)=>{(${register}??={})[${JSON.stringify(path)}]={component,scope};return component};`,
                    `export default /*#__PURE__*/ $canvasRegister(${module.component},()=>({${module.scope.entries}}));`,
                    after,
                ].join('\n');
            },
        },
    };
}

// The components that are there when a preview starts. A file can have other code in the bundle
// while its component is left out, and the application loads after the preview.
export function registeredParts(script: string, parts: Set<string>, ready: Set<string>): string[] {
    const names = script.matchAll(/\$canvasParts\s*\?\?=\s*\{\}\)\s*\[\s*(["'`])(.+?)\1\s*\]/g);
    const found = new Set(Array.from(names, ([, , name]) => name));

    return [...parts].filter((path) => found.has(path) && ready.has(path)).sort();
}

// Make a function of a compiled component. The page calls it with the modules that it has.
export function partCode(code: string, constants: string[], parseAst: Parse): string | undefined {
    // These depend on the place of the file in a bundle, or on the settings of the project.
    if (
        /\bimport\s*\(|import\.meta(?!\.env\b)/.test(code) ||
        constants.some((constant) => code.includes(constant))
    ) {
        return;
    }

    const module = readModule(code, parseAst);

    if (! module) {
        return;
    }

    const text = [module.scope.code, module.body, 'return ' + module.component].join('\n');

    return (
        'function($use){\n' +
        text
            .replaceAll('import.meta.env', 'window.$canvasEnv')
            .replaceAll('process.env.NODE_ENV', '"production"') +
        '\n}'
    );
}

function classes(template: string): Set<string> {
    const values = Array.from(template.matchAll(/\bclass\s*=\s*("[^"]*"|'[^']*')/g), ([, value]) =>
        value.slice(1, -1).split(/[\s'"`,{}()[\]?:]+/),
    );

    return new Set(values.flat().filter(Boolean));
}

// A page can only take a component that needs nothing new. Otherwise it needs a complete build.
export function fitsPage(before: string, after: string): boolean {
    const [first, second] = [before, after].map((source) => parse(source).descriptor);
    const known = classes(before);

    function rest({ script, scriptSetup, styles, customBlocks }: typeof first): string {
        return JSON.stringify(
            [script, scriptSetup, ...styles, ...customBlocks].map(
                (block) => block && [block.type, block.attrs, block.content],
            ),
        );
    }

    return (
        ! first.template?.src &&
        ! second.template?.lang &&
        rest(first) === rest(second) &&
        Array.from(classes(after)).every((value) => known.has(value))
    );
}
