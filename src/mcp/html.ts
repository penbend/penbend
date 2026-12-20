import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import postcss from 'postcss';

import { add, frameTags, type Layer, type Page, textTags } from '../core/model.ts';
import { check, type Input, style } from './canvas.ts';
import { registry, validate } from './tools.ts';

const px: Record<string, string> = {
    width: 'w',
    height: 'h',
    padding: 'padding',
    gap: 'gap',
    'border-radius': 'radius',
    'font-size': 'size',
    'line-height': 'lineHeight',
    'letter-spacing': 'spacing',
    'font-weight': 'weight',
};
const simple: Record<string, string> = {
    'font-family': 'font',
    'text-align': 'align',
    'justify-content': 'justify',
    'align-items': 'items',
};

function styles(value: string): Input {
    const result: Input = {};
    const rules = postcss.parse('x{' + value + '}').nodes;
    check(rules.length === 1 && rules[0].type === 'rule', 'Use inline declarations only.');

    for (const declaration of rules[0].nodes) {
        check(declaration.type === 'decl' && ! declaration.important, 'Use plain CSS declarations.');
        const key = declaration.prop;
        const currentValue = declaration.value;

        if (Object.hasOwn(px, key) && /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(currentValue)) {
            result[px[key]] = Number.parseFloat(currentValue);
        } else if (Object.hasOwn(simple, key)) {
            result[simple[key]] = currentValue;
        } else if (key === 'color') {
            result.color = currentValue;
        } else if (key === 'background' || key === 'background-color') {
            result.fill = currentValue;
        } else if (key === 'display' && ['flex', 'grid', 'block'].includes(currentValue)) {
            if (currentValue === 'grid') {
                result.layout = 'grid';
            } else if (currentValue === 'block') {
                result.layout = 'column';
            } else {
                result.layout = result.layout ?? 'row';
            }
        } else if (key === 'flex-direction' && ['row', 'column'].includes(currentValue)) {
            result.layout = currentValue;
        } else if (key === 'flex-wrap' && currentValue === 'wrap') {
            result.wrap = true;
        } else if (
            key === 'grid-template-columns' &&
            /^repeat\(\s*\d+,\s*1fr\s*\)$/.test(currentValue)
        ) {
            result.columns = Number(currentValue.match(/\d+/)![0]);
        } else {
            throw new Error('Unsupported CSS ' + key + ': ' + currentValue);
        }
    }

    return result;
}

export function writeHtml(
    page: Page,
    html: string,
    parent: string | null,
    x: number,
    y: number,
): { id: string; ids: string[] } {
    const ids: string[] = [];
    const schema = registry.find((tool) => tool.name === 'update_styles')!.inputSchema.properties!
        .style;

    function append(
        child: TemplateChildNode,
        owner: string | null,
        depth: number,
        offset: number,
        inherited: Input,
    ): Layer {
        check(depth < 30 && ids.length < 300, 'HTML exceeds 30 levels or 300 layers.');
        check(
            child.type === 1 || child.type === 2,
            'Use static HTML without expressions, comments or scripts.',
        );
        const tag = child.type === 1 ? child.tag : 'span';
        const isText = (textTags as readonly string[]).includes(tag) && tag !== 'div';
        check(isText || (frameTags as readonly string[]).includes(tag), 'Unsupported tag ' + tag);
        const css: Input & Partial<Pick<Layer, 'size' | 'lineHeight' | 'w' | 'h'>> = {};
        let name = tag;

        if (child.type === 1) {
            for (const attribute of child.props) {
                check(
                    attribute.type === 6 &&
                        attribute.value &&
                        ['style', 'data-name'].includes(attribute.name),
                    'Only style and data-name attributes are supported.',
                );

                if (attribute.name === 'style') {
                    Object.assign(css, styles(attribute.value.content));
                } else {
                    name = attribute.value.content.trim().slice(0, 100) || tag;
                }
            }
        }

        const layer = add(
            page,
            isText ? 'text' : 'frame',
            depth === 0 ? x : 0,
            depth === 0 ? y + offset : 0,
            owner,
        );
        ids.push(layer.id);
        layer.name = name;
        const labels = { ...inherited };

        for (const key of ['color', 'font', 'weight', 'size', 'align', 'lineHeight', 'spacing']) {
            if (key in css) {
                labels[key] = css[key];
                delete css[key];
            }
        }

        if (isText) {
            check(! css.fill, 'Use a wrapping frame for a text background.');
            layer.textTag = tag as Layer['textTag'];

            if (child.type === 2) {
                layer.text = child.content.trim();
            } else {
                layer.text = child.children
                    .map((child) => {
                        check(child.type === 2, 'Text tags only support literal text.');

                        return child.content;
                    })
                    .join('')
                    .trim();
            }

            const { color, ...font } = labels;
            Object.assign(css, font);

            if (color) {
                css.fill = color;
            }

            layer.size = 16;
            layer.weight = 400;
            layer.w = css.w ?? Math.max(20, Math.ceil(layer.text.length * (css.size ?? 16) * 0.6));
            layer.h = css.h ?? Math.ceil(css.lineHeight ?? (css.size ?? 16) * 1.3);
        } else {
            layer.tag = tag as Layer['tag'];
            layer.layout = 'column';
            layer.padding = 0;
            layer.gap = 0;
            layer.fill = '#00000000';
        }

        validate(schema, css, 'style');

        if (Object.keys(css).length) {
            style(page, layer, css);
        }

        if (! isText && child.type === 1) {
            const items = child.children
                .filter((child) => child.type !== 2 || !! child.content.trim())
                .map((child) => append(child, layer.id, depth + 1, 0, labels));
            let cols;

            if (layer.layout === 'row') {
                cols = items.length;
            } else if (layer.layout === 'grid') {
                cols = layer.columns ?? 2;
            } else {
                cols = 1;
            }

            const rows = Math.ceil(items.length / Math.max(1, cols));
            const widths = Array(Math.max(1, cols)).fill(0);
            const heights = Array(rows).fill(0);
            items.forEach((currentLayer, index) => {
                widths[index % cols] = Math.max(widths[index % cols], currentLayer.w);
                heights[Math.floor(index / cols)] = Math.max(
                    heights[Math.floor(index / cols)],
                    currentLayer.h,
                );
            });

            function total(sizes: number[]): number {
                return Math.max(
                    8,
                    2 * layer.padding +
                        sizes.reduce((total, value) => total + value, 0) +
                        Math.max(0, sizes.length - 1) * layer.gap,
                );
            }

            layer.w = css.w ?? total(widths);
            layer.h = css.h ?? total(heights);
        }

        return layer;
    }

    let offset = 0;

    for (const child of parse(html).children) {
        if (child.type === 2 && ! child.content.trim()) {
            continue;
        }

        offset += append(child, parent, 0, offset, {}).h + 16;
    }

    check(ids.length, 'Provide some HTML.');

    return { id: ids[0], ids };
}
