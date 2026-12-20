import {
    atBreakpoint,
    bounds,
    type Breakpoint,
    children,
    forExport,
    frameTag,
    type Layer,
    node,
    type Page,
    type PropValue,
    queries,
    textTags,
} from '../../core/model.ts';
import { isReact } from '../adapter.ts';
import { exportPath, isolate, styleFor, textProps, variables } from '../vue/export.ts';
import { editableProp } from './patch.ts';

export function literal(value: PropValue) {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function attributes(values: Record<string, PropValue> = {}) {
    return Object.entries(values)
        .map(([name, value]) => {
            if (! editableProp(name)) throw Error('Unsupported React property.');
            return ' ' + name + '={' + literal(value) + '}';
        })
        .join('');
}

export function componentImport(path: string, local: string, name = 'default') {
    if (name !== 'default' && ! /^[A-Z][\w$]*$/.test(name)) throw Error('Invalid React export.');
    const binding = name === 'default' ? local : '{ ' + name + (local === name ? '' : ' as ' + local) + ' }';
    return 'import ' + binding + ' from ' + literal(path.replace(/\.[jt]sx$/, '')) + ';';
}

export function componentName(path: string) {
    const name = path.split('/').at(- 1)!.slice(0, - 4);
    return /^[A-Z][a-zA-Z0-9]*$/.test(name) && name !== 'React' ? name : 'CanvasDesign';
}

// Imported aliases and local bindings are always identifiers generated here.
// A text layer named "return", for example, is legal as a prop, but not a variable.
export function declaration(path: string, defaults: Map<string, string>) {
    const names = [...defaults.keys()];
    const ts = path.endsWith('.tsx');
    const params = names.length
        ? '{\n' +
          names
              .map((key, i) => '    ' + key + ': text' + (i + 1) + ' = ' + literal(defaults.get(key)!) + ',')
              .join('\n') +
          '\n}' +
          (ts ? ': { ' + names.map((key) => key + '?: string').join('; ') + ' }' : '')
        : '';
    return (
        'export default function ' +
        componentName(path) +
        '(' +
        params +
        ')' +
        (ts ? ': React.ReactElement' : '') +
        ' {'
    );
}

type Options = {
    path?: string;
    relative?: (dependency: string) => string;
    exports?: Map<string, string>;
};

// A single JSX file can be copied or published atomically. Namespace its CSS
// by the design so that several exports can coexist on the same page.
function scope(doc: Page) {
    let value = 0;
    for (const c of JSON.stringify(doc)) value = (Math.imul(value, 31) + c.charCodeAt(0)) >>> 0;
    return 'pb-' + value.toString(36);
}

export function exportReact(page: Page, frameId?: string, options: Options = {}) {
    const path = options.path ?? 'CanvasDesign.tsx';
    page = forExport(page);
    const d = isolate(page, frameId);
    const root = d !== page ? d.nodes[0] : undefined;
    const region = root ?? bounds(d);
    const prefix = scope(d);
    const names = new Map(d.nodes.map((n, i) => [n.id, prefix + '-' + (i + 1)]));
    const defaults = new Map<string, string>();
    const labels = new Map<string, string>();
    if (root) {
        for (const [id, key] of textProps(d, [
            'children',
            'dangerouslySetInnerHTML',
            'innerHTML',
            'textContent',
        ])) {
            defaults.set(key, node(d, id)!.text);
            labels.set(id, 'text' + defaults.size);
        }
    }

    const imports = ['import * as React from "react";'];
    const aliases = new Map<string, string>();
    const taken = new Set(['React', componentName(path)]);
    for (const css of new Set(d.nodes.map((n) => n.source?.stylesheet))) {
        if (css) imports.push('import ' + literal('./' + css) + ';');
    }
    const components = new Map<string, string>();
    for (const n of d.nodes) {
        if (n.kind === 'card') throw Error('Replace PlaceCard with a React component before exporting.');
        if (! n.source) continue;
        const dependency = exportPath(n);
        if (! isReact(dependency)) throw Error('Select a frame containing only React components.');
        const name = options.exports?.get(n.id) ?? n.source.exportName ?? 'default';
        const key = dependency + ':' + name;
        if (! aliases.has(key)) {
            const base = name === 'default' ? componentName(dependency) : name;
            let local = base;
            for (let i = 2; taken.has(local); i ++) local = base + i;
            taken.add(local);
            const relative =
                options.relative?.(dependency) ?? './' + dependency.split('/').slice(1).join('/');
            imports.push(componentImport(relative, local, name));
            aliases.set(key, local);
        }
        components.set(n.id, aliases.get(key)!);
    }

    function render(n: Layer, depth: number): string {
        const indent = '    '.repeat(depth);
        const cls = 'className="' + names.get(n.id) + '"';
        const items = children(d, n.id);
        if (n.source) {
            const tag = components.get(n.id)!;
            const start = '<' + tag + attributes(n.source.values);
            const value = n.source.slots?.default;
            const inner = [
                ...items.filter((item) => item.beforeText).map((item) => render(item, depth + 2)),
                ...(value !== undefined ? [indent + '        {' + literal(value) + '}'] : []),
                ...items.filter((item) => ! item.beforeText).map((item) => render(item, depth + 2)),
            ];
            const body = inner.length
                ? '>\n' + inner.join('\n') + '\n' + indent + '    </' + tag + '>'
                : ' />';
            return indent + '<div ' + cls + '>\n' + indent + '    ' + start + body + '\n' + indent + '</div>';
        }
        if (n.kind === 'text') {
            const tag = n.textTag && textTags.includes(n.textTag) ? n.textTag : 'div';
            const value = labels.get(n.id) ?? literal(n.text);
            return indent + '<' + tag + ' ' + cls + '>{' + value + '}</' + tag + '>';
        }
        const tag = frameTag(n);
        const start = indent + '<' + tag + ' ' + cls;
        if (! items.length) return start + ' />';
        return (
            start +
            '>\n' +
            items.map((item) => render(item, depth + 1)).join('\n') +
            '\n' +
            indent +
            '</' +
            tag +
            '>'
        );
    }

    function styles(doc: Page) {
        const rules = new Map<string, Record<string, string>>();
        const wrapper = {
            position: 'relative',
            width: region.w + 'px',
            height: region.h + 'px',
            ...variables(doc),
        };
        rules.set(prefix, wrapper);
        for (const n of doc.nodes) {
            const css = styleFor(doc, n, region);
            if (n.id === root?.id) {
                for (const [key, value] of Object.entries(css))
                    if (/^(?:(?:min|max)-)?(?:width|height)$/.test(key))
                        Object.assign(wrapper, { [key]: value });
                css.position = 'relative';
            }
            const cls = names.get(n.id)!;
            rules.set(cls, css);
            if (n.source) {
                const fill: Record<string, string> = {};
                if (n.widthMode === 'fill') fill.width = '100%';
                if (n.heightMode === 'fill') fill.height = '100%';
                rules.set(cls + ' > :only-child', fill);
            }
        }
        return rules;
    }
    const rules: string[] = [];
    const base = styles(d);
    function write(doc: Page, responsive = false) {
        const indent = responsive ? '    ' : '';
        for (const [cls, css] of responsive ? styles(doc) : base) {
            const original = responsive ? base.get(cls)! : {};
            const values = Object.keys({ ...original, ...css })
                .filter((key) => css[key] !== original[key])
                .map((key) => indent + '    ' + key + ': ' + (css[key] ?? 'initial') + ';');
            if (values.length) rules.push(indent + '.' + cls + ' {', ...values, indent + '}');
        }
    }
    write(d);
    for (const key of Object.keys(queries) as Breakpoint[]) {
        if (! d.nodes.some((n) => n.responsive?.[key])) continue;
        rules.push('@media ' + queries[key] + ' {');
        write(atBreakpoint(d, key), true);
        rules.push('}');
    }
    const css = rules
        .join('\n')
        .replace(/[\\`$]/g, '\\$&')
        .replaceAll('<', '\\u003c');
    return [
        ...imports,
        '',
        'const styles = `',
        css,
        '`;',
        '',
        declaration(path, defaults),
        '    return (',
        '        <div className="' + prefix + '">',
        ...children(d, null).map((n) => render(n, 3)),
        '            <style>{styles}</style>',
        '        </div>',
        '    );',
        '}',
        '',
    ].join('\n');
}
