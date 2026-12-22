import { babelParse, compileScript, compileStyle, compileTemplate, parse } from '@vue/compiler-sfc';
import { transform } from 'sucrase';

import { isReact } from '../../frameworks/adapter.ts';
import { inspectReact, reactComponent, usageFields } from '../../frameworks/react/inspect.ts';
import { instrumentReact, markReactPropText } from '../../frameworks/react/instrument.ts';
import { findPlaces } from '../../frameworks/shared/textPlaces.ts';
import { instrumentEntry, markPropText } from '../../frameworks/vue/instrument.ts';
import { sandboxDocument, sandboxStyles } from './document.ts';

import type { EntrySource } from '../../frameworks/shared/nested.ts';

type Component = NonNullable<ReturnType<typeof reactComponent>>;

export interface Bundle {
    react?: { component: Component; fields: Record<string, Component['fields']>; path: string };
    entry?: EntrySource;
    files: string[];
    factory: string;
    css: string;
}

export function resolveLocal(from: string, spec: string): string {
    const parts = from.split('/').slice(0, -1);

    if (! /^\.\.?\//.test(spec) || ! /\.(?:vue|css|tsx?|jsx?)$/.test(spec) || /[?#\\]/.test(spec)) {
        throw new Error(
            'Unsupported import ' +
                spec +
                ' in ' +
                from +
                '. Use relative component, CSS, JS or TS files with extensions.',
        );
    }

    for (const part of spec.split('/')) {
        if (part === '.') {
            continue;
        }

        if (part === '..') {
            if (parts.length < 2) {
                throw new Error('Import outside the project');
            }

            parts.pop();
        } else {
            if (! part || part.startsWith('.') || part === 'node_modules') {
                throw new Error('Unsupported import ' + spec);
            }

            parts.push(part);
        }
    }

    return parts.join('/');
}

function compileSource(source: string, path: string, index: number): { code: string; css: string } {
    if (path.endsWith('.vue')) {
        return compileVue(source, path, index);
    }

    if (path.endsWith('.css')) {
        return { code: '', css: source };
    }

    return { code: source, css: '' };
}

function compileVue(
    source: string,
    filename: string,
    index: number,
): { code: string; css: string } {
    const { descriptor: currentDescriptor, errors } = parse(source, { filename });

    if (errors.length) {
        throw errors[0];
    }

    const id = 'data-v-preview' + index;
    const scoped = currentDescriptor.styles.some((style) => style.scoped);

    if (
        [
            currentDescriptor.script,
            currentDescriptor.scriptSetup,
            currentDescriptor.template,
            ...currentDescriptor.styles,
        ].some((block) => block?.src) ||
        currentDescriptor.template?.lang ||
        currentDescriptor.styles.some(
            (style) => style.module || (style.lang && style.lang !== 'css'),
        )
    ) {
        throw new Error('External blocks, CSS modules and preprocessors are unsupported.');
    }

    const css = currentDescriptor.styles
        .map((style) => {
            const result = compileStyle({
                source: style.content,
                id,
                filename,
                scoped: style.scoped,
            });

            if (result.errors.length) {
                throw result.errors[0];
            }

            return result.code;
        })
        .join('\n');
    let code = 'const __preview = {}';

    if (currentDescriptor.script || currentDescriptor.scriptSetup) {
        const result = compileScript(currentDescriptor, {
            id,
            genDefaultAs: '__preview',
            inlineTemplate: !! currentDescriptor.scriptSetup,
        });
        code = result.content;
    }

    if (! currentDescriptor.scriptSetup && currentDescriptor.template) {
        const result = compileTemplate({
            source: currentDescriptor.template.content,
            filename,
            id,
            scoped,
        });

        if (result.errors.length) {
            throw result.errors[0];
        }

        code += '\n' + result.code + '\n__preview.render = render';
    }

    if (scoped) {
        code += '\n__preview.__scopeId = ' + JSON.stringify(id);
    }

    return { code: code + '\nexport default __preview', css };
}

// Build a small closed module graph. No source is evaluated in the editor.
export async function bundlePreview(
    entry: string,
    read: (path: string) => Promise<string>,
    instrument = false,
): Promise<Bundle> {
    const files: string[] = [];
    const modules: string[] = [];
    const styles: string[] = [];
    let original: EntrySource | undefined;
    const directChildren = new Set<string>();
    const react = isReact(entry);
    let meta: Bundle['react'];
    const children = new Map<string, Set<string>>();
    const sources = new Map<string, string>();

    async function get(path: string): Promise<string> {
        const saved = sources.get(path);

        if (saved !== undefined) {
            return saved;
        }

        const text = await read(path);

        if (text == null) {
            throw new Error('Missing file ' + path);
        }

        sources.set(path, text);

        return text;
    }

    async function dependency(from: string, spec: string): Promise<string> {
        if (! react || ! /^\.\.?\//.test(spec) || /\.[\w]+$/.test(spec)) {
            return resolveLocal(from, spec);
        }

        for (const suffix of [
            '.tsx',
            '.jsx',
            '.ts',
            '.js',
            '/index.tsx',
            '/index.jsx',
            '/index.ts',
            '/index.js',
        ]) {
            const file = resolveLocal(from, spec + suffix);

            try {
                await get(file);

                return file;
            } catch {
                // A pinned GitHub tree or user-selected directory can omit any candidate.
            }
        }

        throw new Error('Missing local dependency ' + spec);
    }

    let remaining = 4_000_000;

    async function add(path: string): Promise<number> {
        if (files.includes(path)) {
            return files.indexOf(path);
        }

        if (files.length >= 60) {
            throw new Error('Preview exceeds 60 dependencies.');
        }

        const index = files.push(path) - 1;
        let source = await get(path);

        if (react && path === entry) {
            const component = reactComponent(source);

            if (! component) {
                throw new Error('Choose a default or single named component.');
            }

            meta = { component, fields: {}, path };

            if (instrument) {
                const result = instrumentReact(source);
                await findPlaces(result, path);
                original = result.entry;
                source = result.code;

                for (const site of original.sites) {
                    const spec = result.imports.get(site.name);

                    if (! spec?.startsWith('.')) {
                        continue;
                    }

                    const file = await dependency(path, spec);

                    if (! isReact(file)) {
                        continue;
                    }

                    const child = inspectReact(await get(file), site.importName);

                    if (! child) {
                        continue;
                    }

                    const exports = children.get(file) ?? new Set<string>();
                    exports.add(child.name);
                    children.set(file, exports);
                    // A repository patch can replace existing static props only.
                    const fields = usageFields(child, site, file).filter((field) =>
                        site.attrs.some(
                            (attribute) => attribute.key === field.key && ! attribute.locked,
                        ),
                    );
                    site.props = Object.fromEntries(fields.map((field) => [field.key, field.kind]));
                    meta.fields[site.id] = fields;
                }
            }
        } else if (react && children.has(path)) {
            source = markReactPropText(source, children.get(path));
        } else if (instrument && path === entry) {
            const result = instrumentEntry(source);
            await findPlaces(result, path);

            for (const spec of result.imports.values()) {
                if (spec.startsWith('.')) {
                    directChildren.add(resolveLocal(path, spec));
                }
            }

            original = result.entry;
            source = result.code;
        } else if (directChildren.has(path)) {
            source = markPropText(source);
        }

        remaining -= source.length;

        if (remaining < 0) {
            throw new Error('Preview exceeds the source size limit.');
        }

        const { code, css } = compileSource(source, path, index);
        const js = transform(code, {
            transforms: isReact(path) ? ['typescript', 'jsx'] : ['typescript'],
            jsxPragma: 'PreviewReact.React.createElement',
            jsxFragmentPragma: 'PreviewReact.React.Fragment',
            production: true,
            disableESTransforms: true,
        }).code;
        const imports = new Map<string, number>();

        for (const statement of babelParse(js, { sourceType: 'module' }).program.body) {
            if (
                statement.type !== 'ImportDeclaration' &&
                statement.type !== 'ExportNamedDeclaration' &&
                statement.type !== 'ExportAllDeclaration'
            ) {
                continue;
            }

            const spec = statement.source?.value;

            if (! spec || spec === (react ? 'react' : 'vue')) {
                continue;
            }

            imports.set(spec, await add(await dependency(path, spec)));
        }

        styles.push(css);
        const compiled = transform(js, { transforms: ['imports'], disableESTransforms: true }).code;
        modules[index] =
            '[function(require,exports,module){\n' +
            compiled +
            '\n},' +
            JSON.stringify(Object.fromEntries(imports)) +
            ']';

        return index;
    }

    await add(entry);
    const factory = `(()=>{
        const modules=[${modules.join(',\n')}],cache=[]
        function load(i){
            if(cache[i])return cache[i].exports
            const [execute,deps]=modules[i]
            const m=cache[i]={exports:{}}
            execute(key=>{
                ${react ? 'if(key===\'react\')return PreviewReact.React' : 'if(key===\'vue\')return Vue'}
                if(!Object.hasOwn(deps,key))throw Error('Unknown import '+key)
                return load(deps[key])
            },m.exports,m)
            return m.exports
        }
        return load(0)[${JSON.stringify(meta?.component.name ?? 'default')}]
    })()`;

    return { react: meta, entry: original, factory, files, css: styles.join('\n') };
}

export function previewDocument(bundle: Bundle, runtime: string, boot: string): string {
    if (bundle.react) {
        const { component, fields, path } = bundle.react;

        return sandboxDocument(
            runtime,
            boot,
            'window.$canvasFields=' + JSON.stringify(fields) + ';',
            'document.head.appendChild(document.createElement("style")).textContent=' +
                JSON.stringify(sandboxStyles(bundle.css)),
            'mountReact(' +
                bundle.factory +
                ',PreviewReact.React,PreviewReact.createRoot,' +
                JSON.stringify(component.fields) +
                ',undefined,' +
                JSON.stringify(path) +
                ')',
        );
    }

    return sandboxDocument(
        runtime,
        boot,
        'mountPreview(()=>' +
            bundle.factory +
            ',' +
            JSON.stringify(sandboxStyles(bundle.css)) +
            ')',
    );
}
