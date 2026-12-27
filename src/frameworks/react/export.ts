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
import {
    exportPath,
    fontImports,
    imageTag,
    isolate,
    startTag,
    styleFor,
    textProps,
    variables,
} from '../shared/export.ts';
import { editableProp } from './patch.ts';

export function literal(value: PropValue): string {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function attributes(values: Record<string, PropValue> = {}): string {
    return Object.entries(values)
        .map(([name, value]) => {
            if (! editableProp(name)) {
                throw new Error('Unsupported React property.');
            }

            return ' ' + name + '={' + literal(value) + '}';
        })
        .join('');
}

export function componentImport(path: string, local: string, name = 'default'): string {
    if (name !== 'default' && ! /^[A-Z][\w$]*$/.test(name)) {
        throw new Error('Invalid React export.');
    }

    const binding =
        name === 'default' ? local : '{ ' + name + (local === name ? '' : ' as ' + local) + ' }';

    return 'import ' + binding + ' from ' + literal(path.replace(/\.[jt]sx$/, '')) + ';';
}

export function componentName(path: string): string {
    const name = path.split('/').at(-1)!.slice(0, -4);

    return /^[A-Z][a-zA-Z0-9]*$/.test(name) && name !== 'React' ? name : 'CanvasDesign';
}

// Imported aliases and local bindings are always identifiers generated here.
// A text layer named "return", for example, is legal as a prop, but not a variable.
export function declaration(path: string, defaults: Map<string, string>): string {
    const names = [...defaults.keys()];
    const ts = path.endsWith('.tsx');
    const params = names.length
        ? '{\n' +
          names
              .map(
                  (key, index) =>
                      '    ' +
                      key +
                      ': text' +
                      (index + 1) +
                      ' = ' +
                      literal(defaults.get(key)!) +
                      ',',
              )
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

interface Options {
    path?: string;
    relative?: (dependency: string) => string;
    exports?: Map<string, string>;
    // The src attribute of each image, and the imports for these attributes.
    images?: ReadonlyMap<string, string>;
    pictures?: Iterable<string>;
}

// A single JSX file can be copied or published atomically. Namespace its CSS
// by the design so that several exports can coexist on the same page.
function scope(page: Page): string {
    let value = 0;

    for (const character of JSON.stringify(page)) {
        value = (Math.imul(value, 31) + character.charCodeAt(0)) >>> 0;
    }

    return 'pb-' + value.toString(36);
}

export function exportReact(page: Page, frameId?: string, options: Options = {}): string {
    const path = options.path ?? 'CanvasDesign.tsx';
    page = forExport(page);
    const currentPage = isolate(page, frameId);
    const root = currentPage !== page ? currentPage.nodes[0] : undefined;
    const region = root ?? bounds(currentPage);
    const prefix = scope(currentPage);
    const names = new Map(
        currentPage.nodes.map((layer, index) => [layer.id, prefix + '-' + (index + 1)]),
    );
    const defaults = new Map<string, string>();
    const labels = new Map<string, string>();

    if (root) {
        for (const [id, key] of textProps(currentPage, [
            'children',
            'dangerouslySetInnerHTML',
            'innerHTML',
            'textContent',
        ])) {
            defaults.set(key, node(currentPage, id)!.text);
            labels.set(id, 'text' + defaults.size);
        }
    }

    const imports = ['import * as React from "react";', ...(options.pictures ?? [])];
    const aliases = new Map<string, string>();
    const taken = new Set(['React', componentName(path)]);

    for (const css of new Set(currentPage.nodes.map((layer) => layer.source?.stylesheet))) {
        if (css) {
            imports.push('import ' + literal('./' + css) + ';');
        }
    }

    const components = new Map<string, string>();

    for (const currentLayer of currentPage.nodes) {
        if (currentLayer.kind === 'card') {
            throw new Error('Replace PlaceCard with a React component before exporting.');
        }

        if (! currentLayer.source) {
            continue;
        }

        const dependency = exportPath(currentLayer);

        if (! isReact(dependency)) {
            throw new Error('Select a frame containing only React components.');
        }

        const name =
            options.exports?.get(currentLayer.id) ?? currentLayer.source.exportName ?? 'default';
        const key = dependency + ':' + name;

        if (! aliases.has(key)) {
            const base = name === 'default' ? componentName(dependency) : name;
            let local = base;

            for (let currentIndex = 2; taken.has(local); currentIndex++) {
                local = base + currentIndex;
            }

            taken.add(local);
            const relative =
                options.relative?.(dependency) ?? './' + dependency.split('/').slice(1).join('/');
            imports.push(componentImport(relative, local, name));
            aliases.set(key, local);
        }

        components.set(currentLayer.id, aliases.get(key)!);
    }

    function render(layer: Layer, depth: number): string {
        const indent = '    '.repeat(depth);
        const currentClassName = 'className="' + names.get(layer.id) + '"';
        const items = children(currentPage, layer.id);

        if (layer.source) {
            const tag = components.get(layer.id)!;
            const start = '<' + tag + attributes(layer.source.values);
            const value = layer.source.slots?.default;
            const inner = [
                ...items.filter((item) => item.beforeText).map((item) => render(item, depth + 2)),
                ...(value !== undefined ? [indent + '        {' + literal(value) + '}'] : []),
                ...items.filter((item) => ! item.beforeText).map((item) => render(item, depth + 2)),
            ];
            const body = inner.length
                ? '>\n' + inner.join('\n') + '\n' + indent + '    </' + tag + '>'
                : ' />';

            return (
                indent +
                '<div ' +
                currentClassName +
                '>\n' +
                indent +
                '    ' +
                start +
                body +
                '\n' +
                indent +
                '</div>'
            );
        }

        if (layer.kind === 'text') {
            const tag = layer.textTag && textTags.includes(layer.textTag) ? layer.textTag : 'div';
            const value = labels.get(layer.id) ?? literal(layer.text);

            return indent + '<' + tag + ' ' + currentClassName + '>{' + value + '}</' + tag + '>';
        }

        const image = imageTag(layer, currentClassName, options.images);

        if (image) {
            return indent + image;
        }

        const tag = frameTag(layer);
        const start = indent + startTag(tag) + ' ' + currentClassName;

        if (! items.length) {
            return start + ' />';
        }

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

    function styles(page: Page): Map<string, Record<string, string>> {
        const rules = new Map<string, Record<string, string>>();
        const wrapper = {
            position: 'relative',
            width: region.w + 'px',
            height: region.h + 'px',
            ...variables(page),
        };
        rules.set(prefix, wrapper);

        for (const layer of page.nodes) {
            const css = styleFor(page, layer, region);

            if (layer.id === root?.id) {
                for (const [key, value] of Object.entries(css)) {
                    if (/^(?:(?:min|max)-)?(?:width|height)$/.test(key)) {
                        Object.assign(wrapper, { [key]: value });
                    }
                }

                css.position = 'relative';
            }

            const className = names.get(layer.id)!;
            rules.set(className, css);

            if (layer.source) {
                const fill: Record<string, string> = {};

                if (layer.widthMode === 'fill') {
                    fill.width = '100%';
                }

                if (layer.heightMode === 'fill') {
                    fill.height = '100%';
                }

                rules.set(className + ' > :only-child', fill);
            }
        }

        return rules;
    }

    const rules = fontImports(currentPage);
    const base = styles(currentPage);

    function write(page: Page, responsive = false): void {
        const indent = responsive ? '    ' : '';

        for (const [className, css] of responsive ? styles(page) : base) {
            const original = responsive ? base.get(className)! : {};
            const values = Object.keys({ ...original, ...css })
                .filter((key) => css[key] !== original[key])
                .map((key) => indent + '    ' + key + ': ' + (css[key] ?? 'initial') + ';');

            if (values.length) {
                rules.push(indent + '.' + className + ' {', ...values, indent + '}');
            }
        }
    }

    write(currentPage);

    for (const key of Object.keys(queries) as Breakpoint[]) {
        if (! currentPage.nodes.some((layer) => layer.responsive?.[key])) {
            continue;
        }

        rules.push('@media ' + queries[key] + ' {');
        write(atBreakpoint(currentPage, key), true);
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
        ...children(currentPage, null).map((layer) => render(layer, 3)),
        '            <style>{styles}</style>',
        '        </div>',
        '    );',
        '}',
        '',
    ].join('\n');
}
