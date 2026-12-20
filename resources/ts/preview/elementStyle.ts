import { encode } from '../../../engine/types.ts';
import { alignments, decorations, fonts, typeKeys } from '../playground/appearance.ts';
import { layoutFields } from './layout.ts';

import type { PropValue } from '../playground/model.ts';

export const dimensions = [
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-radius',
] as const;
export const styleKeys = [
    ...dimensions,
    'opacity',
    ...layoutFields.map((f) => f.property),
    'direction',
    'gap',
    'width',
    'height',
    'color',
    'background-color',
    ...typeKeys,
] as const;
export type ElementStyle = Partial<Record<(typeof styleKeys)[number], string>>
export type StaticStyle = { start: number; end: number; value: string }

// Safari private windows can perturb sampled pixels. Read the CSSOM channels directly.
export function computedColor(value: string) {
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
    if (rgb)
        return (
            '#' +
            rgb
                .slice(1)
                .map((n) => Number(n).toString(16).padStart(2, '0'))
                .join('')
        );
    return /^rgba\([\d,\s]+,\s*0\)$/.test(value) ? 'transparent' : value;
}

export function tokenLinks(css: string) {
    const links: ElementStyle = {};
    for (const declaration of css.split(';')) {
        const [key, value] = declaration.split(':').map((s) => s.trim());
        if (
            (key === 'color' || key === 'background-color') &&
            value?.startsWith('var(') &&
            validStyle(key, value)
        )
            links[key] = value;
    }
    return links;
}

export function validStyle(key: string, value: unknown): value is string {
    if (typeof value !== 'string') return false;
    if (key === 'color' || key === 'background-color')
        return /^(?:#[\da-fA-F]{6}|transparent|var\(--[\w-]{1,120}\))$/.test(value);
    if (key === 'width' || key === 'height')
        return /^(?:fit-content|max-content|100%|auto|\d{1,4}(?:\.\d{1,2})?px)$/.test(value);
    if (key === 'opacity') return /^(?:0(?:\.\d{1,2})?|1)$/.test(value);
    if (key === 'border-radius')
        return /^\d{1,4}(?:\.\d{1,2})?px(?: \d{1,4}(?:\.\d{1,2})?px){0,3}$/.test(value);
    if (key === 'font-family') return fonts.includes(value);
    if (key === 'font-style') return value === 'normal' || value === 'italic';
    if (key === 'text-align') return alignments.some((v) => v === value);
    if (key === 'text-decoration-line') return decorations.some((v) => v === value);
    if (key === 'letter-spacing')
        return /^-?\d{1,3}(?:\.\d{1,2})?px$/.test(value) && Math.abs(parseFloat(value)) <= 100;
    if (key === 'line-height') return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value) && parseFloat(value) > 0;
    if (key === 'font-weight') return /^[1-9]00$/.test(value);
    if (key === 'gap' || key === 'font-size' || dimensions.some((d) => d === key))
        return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value);
    return layoutFields.some((f) => f.property === key && f.options.some(([css]) => css === value));
}

// Only merge simple, unambiguous declarations. Leave complex CSS to the source editor.
export function simpleStyle(text: string) {
    const seen = new Set<string>();
    for (const part of text.split(';')) {
        if (! part.trim()) continue;
        const match = /^\s*([\w-]+)\s*:\s*([\w\s.,%#()/-]+)$/i.exec(part);
        if (! match || part.includes('/*') || seen.has(match[1].toLowerCase())) return false;
        const key = match[1].toLowerCase();
        if (
            ['font', 'padding', 'background', 'border-radius', 'text-decoration'].includes(key) &&
            [...seen].some((name) => name.startsWith(key + '-'))
        )
            return false;
        if (key === 'font' && seen.has('line-height')) return false;
        if (key === 'all') return false;
        seen.add(key);
    }
    return true;
}

export function styleEdit(
    insert: number,
    original: StaticStyle | undefined,
    values: Record<string, PropValue>,
) {
    if (! Object.keys(values).length) throw Error('Empty style edit.');
    let css = original?.value ?? '';
    for (const [key, value] of Object.entries(values)) {
        if (! validStyle(key, value)) throw Error('Unsupported style property or value.');
        const re = new RegExp('(^|;)(\\s*' + key + '\\s*:\\s*)([^;]*?)(\\s*)(?=;|$)', 'i');
        if (re.test(css))
            css = css.replace(re, (_, start, prefix, _old, spaces) => start + prefix + value + spaces);
        else
            css +=
                (css.trim() ? (css.trimEnd().endsWith(';') ? ' ' : '; ') : '') + key + ': ' + value + ';';
    }
    return {
        start: original?.start ?? insert,
        end: original?.end ?? insert,
        text: (original ? '' : ' ') + 'style="' + encode(css) + '"',
    };
}
