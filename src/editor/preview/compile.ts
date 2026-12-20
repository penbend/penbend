import { babelParse, compileScript, compileStyle, compileTemplate, parse } from '@vue/compiler-sfc';
import { transform } from 'sucrase';

import { instrumentEntry, markPropText } from '../../frameworks/vue/instrument.ts';
import { sandboxDocument } from './document.ts';

import type { EntrySource } from '../../frameworks/vue/nested.ts';

export type Bundle = { entry?: EntrySource; files: string[]; factory: string; css: string }

export function resolveLocal(from: string, spec: string) {
    const parts = from.split('/').slice(0, - 1);
    if (! /^\.\.?\//.test(spec) || ! /\.(?:vue|css|ts|js)$/.test(spec) || /[?#\\]/.test(spec))
        throw Error(
            'Unsupported import ' +
                spec +
                ' in ' +
                from +
                '. Use relative Vue, CSS, JS or TS files with extensions.',
        );
    for (const part of spec.split('/')) {
        if (part === '.') continue;
        if (part === '..') {
            if (parts.length < 2) throw Error('Import outside the project');
            parts.pop();
        } else {
            if (! part || part.startsWith('.') || part === 'node_modules')
                throw Error('Unsupported import ' + spec);
            parts.push(part);
        }
    }
    return parts.join('/');
}

function compileVue(source: string, filename: string, index: number) {
    const { descriptor: d, errors } = parse(source, { filename });
    if (errors.length) throw errors[0];
    const id = 'data-v-preview' + index;
    const scoped = d.styles.some((s) => s.scoped);
    if (
        [d.script, d.scriptSetup, d.template, ...d.styles].some((b) => b?.src) ||
        d.template?.lang ||
        d.styles.some((s) => s.module || (s.lang && s.lang !== 'css'))
    )
        throw Error('External blocks, CSS modules and preprocessors are unsupported.');
    const css = d.styles
        .map((s) => {
            const result = compileStyle({ source: s.content, id, filename, scoped: s.scoped });
            if (result.errors.length) throw result.errors[0];
            return result.code;
        })
        .join('\n');
    let code = 'const __preview = {}';
    if (d.script || d.scriptSetup) {
        const result = compileScript(d, {
            id,
            genDefaultAs: '__preview',
            inlineTemplate: !! d.scriptSetup,
        });
        code = result.content;
    }
    if (! d.scriptSetup && d.template) {
        const result = compileTemplate({ source: d.template.content, filename, id, scoped });
        if (result.errors.length) throw result.errors[0];
        code += '\n' + result.code + '\n__preview.render = render';
    }
    if (scoped) code += '\n__preview.__scopeId = ' + JSON.stringify(id);
    return { code: code + '\nexport default __preview', css };
}

// Build a small closed module graph. No source is evaluated in the editor.
export async function bundlePreview(
    entry: string,
    read: (path: string) => Promise<string>,
    instrument = false,
): Promise<Bundle> {
    const files: string[] = [],
        modules: string[] = [],
        styles: string[] = [];
    let original: EntrySource | undefined;
    const directChildren = new Set<string>();
    let remaining = 4_000_000;
    async function add(path: string): Promise<number> {
        if (files.includes(path)) return files.indexOf(path);
        if (files.length >= 60) throw Error('Preview exceeds 60 dependencies.');
        const index = files.push(path) - 1;
        let source = await read(path);
        if (instrument && path === entry) {
            const result = instrumentEntry(source);
            for (const spec of result.imports.values())
                if (spec.startsWith('.')) directChildren.add(resolveLocal(path, spec));
            original = result.entry;
            source = result.code;
        } else if (directChildren.has(path)) source = markPropText(source);
        remaining -= source.length;
        if (remaining < 0) throw Error('Preview exceeds the source size limit.');
        const { code, css } = path.endsWith('.vue')
            ? compileVue(source, path, index)
            : path.endsWith('.css')
              ? { code: '', css: source }
              : { code: source, css: '' };
        const js = transform(code, { transforms: ['typescript'], disableESTransforms: true }).code;
        const imports = new Map<string, number>();
        for (const n of babelParse(js, { sourceType: 'module' }).program.body) {
            if (
                n.type !== 'ImportDeclaration' &&
                n.type !== 'ExportNamedDeclaration' &&
                n.type !== 'ExportAllDeclaration'
            )
                continue;
            const spec = n.source?.value;
            if (! spec || spec === 'vue') continue;
            imports.set(spec, await add(resolveLocal(path, spec)));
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
                if(key==='vue')return Vue
                if(!Object.hasOwn(deps,key))throw Error('Unknown import '+key)
                return load(deps[key])
            },m.exports,m)
            return m.exports
        }
        return load(0).default
    })()`;
    return { entry: original, factory, files, css: styles.join('\n') };
}

export function previewDocument(bundle: Bundle, runtime: string, boot: string) {
    return sandboxDocument(
        runtime,
        boot,
        'mountPreview(()=>' + bundle.factory + ',' + JSON.stringify(bundle.css) + ')',
    );
}
