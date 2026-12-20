import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import postcss from 'postcss';

import { add, frameTags, type Layer, type Page, textTags } from '../../resources/ts/playground/model.ts';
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
function styles(value: string) {
    const result: Input = {};
    const rules = postcss.parse('x{' + value + '}').nodes;
    check(rules.length === 1 && rules[0].type === 'rule', 'Use inline declarations only.');
    for (const d of rules[0].nodes) {
        check(d.type === 'decl' && ! d.important, 'Use plain CSS declarations.');
        const k = d.prop,
            v = d.value;
        if (Object.hasOwn(px, k) && /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(v))
            result[px[k]] = Number.parseFloat(v);
        else if (Object.hasOwn(simple, k)) result[simple[k]] = v;
        else if (k === 'color') result.color = v;
        else if (k === 'background' || k === 'background-color') result.fill = v;
        else if (k === 'display' && ['flex', 'grid', 'block'].includes(v))
            result.layout = v === 'grid' ? 'grid' : v === 'block' ? 'column' : (result.layout ?? 'row');
        else if (k === 'flex-direction' && ['row', 'column'].includes(v)) result.layout = v;
        else if (k === 'flex-wrap' && v === 'wrap') result.wrap = true;
        else if (k === 'grid-template-columns' && /^repeat\(\s*\d+,\s*1fr\s*\)$/.test(v))
            result.columns = Number(v.match(/\d+/)![0]);
        else throw Error('Unsupported CSS ' + k + ': ' + v);
    }
    return result;
}
export function writeHtml(page: Page, html: string, parent: string | null, x: number, y: number) {
    const ids: string[] = [];
    const schema = registry.find((t) => t.name === 'update_styles')!.inputSchema.properties!.style;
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
        if (child.type === 1)
            for (const attr of child.props) {
                check(
                    attr.type === 6 && attr.value && ['style', 'data-name'].includes(attr.name),
                    'Only style and data-name attributes are supported.',
                );
                if (attr.name === 'style') Object.assign(css, styles(attr.value.content));
                else name = attr.value.content.trim().slice(0, 100) || tag;
            }
        const n = add(
            page,
            isText ? 'text' : 'frame',
            depth === 0 ? x : 0,
            depth === 0 ? y + offset : 0,
            owner,
        );
        ids.push(n.id);
        n.name = name;
        const labels = { ...inherited };
        for (const key of ['color', 'font', 'weight', 'size', 'align', 'lineHeight', 'spacing']) {
            if (key in css) {
                labels[key] = css[key];
                delete css[key];
            }
        }
        if (isText) {
            check(! css.fill, 'Use a wrapping frame for a text background.');
            n.textTag = tag as Layer['textTag'];
            if (child.type === 2) n.text = child.content.trim();
            else
                n.text = child.children
                    .map((c) => {
                        check(c.type === 2, 'Text tags only support literal text.');
                        return c.content;
                    })
                    .join('')
                    .trim();
            const { color, ...font } = labels;
            Object.assign(css, font);
            if (color) css.fill = color;
            n.size = 16;
            n.weight = 400;
            n.w = css.w ?? Math.max(20, Math.ceil(n.text.length * (css.size ?? 16) * 0.6));
            n.h = css.h ?? Math.ceil(css.lineHeight ?? (css.size ?? 16) * 1.3);
        } else {
            n.tag = tag as Layer['tag'];
            n.layout = 'column';
            n.padding = 0;
            n.gap = 0;
            n.fill = '#00000000';
        }
        validate(schema, css, 'style');
        if (Object.keys(css).length) style(page, n, css);
        if (! isText && child.type === 1) {
            const items = child.children
                .filter((c) => c.type !== 2 || !! c.content.trim())
                .map((c) => append(c, n.id, depth + 1, 0, labels));
            const cols = n.layout === 'row' ? items.length : n.layout === 'grid' ? (n.columns ?? 2) : 1;
            const rows = Math.ceil(items.length / Math.max(1, cols));
            const widths = Array(Math.max(1, cols)).fill(0),
                heights = Array(rows).fill(0);
            items.forEach((v, i) => {
                widths[i % cols] = Math.max(widths[i % cols], v.w);
                heights[Math.floor(i / cols)] = Math.max(heights[Math.floor(i / cols)], v.h);
            });
            const total = (sizes: number[]) =>
                Math.max(
                    8,
                    2 * n.padding +
                        sizes.reduce((t, v) => t + v, 0) +
                        Math.max(0, sizes.length - 1) * n.gap,
                );
            n.w = css.w ?? total(widths);
            n.h = css.h ?? total(heights);
        }
        return n;
    }
    let offset = 0;
    for (const child of parse(html).children) {
        if (child.type === 2 && ! child.content.trim()) continue;
        offset += append(child, parent, 0, offset, {}).h + 16;
    }
    check(ids.length, 'Provide some HTML.');
    return { id: ids[0], ids };
}
