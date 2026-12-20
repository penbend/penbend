import { alignments, decorations, fonts, typeKeys } from './appearance.ts';
import { encode } from './encode.ts';
import { layoutFields } from './layout.ts';

import type { PropValue } from './model.ts';

export const dimensions = [
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-radius',
] as const;
const margins = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'] as const;

export const styleKeys = [
    ...dimensions,
    ...margins,
    'opacity',
    ...layoutFields.map((layoutField) => layoutField.property),
    'direction',
    'gap',
    'width',
    'height',
    'color',
    'background-color',
    ...typeKeys,
] as const;

export type ElementStyle = Partial<Record<(typeof styleKeys)[number], string>>;

export interface StaticStyle {
    start: number;
    end: number;
    value: string;
}

// Safari private windows can perturb sampled pixels. Read the CSSOM channels directly.
export function computedColor(value: string): string {
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);

    if (rgb) {
        return (
            '#' +
            rgb
                .slice(1)
                .map((channel) => Number(channel).toString(16).padStart(2, '0'))
                .join('')
        );
    }

    return /^rgba\([\d,\s]+,\s*0\)$/.test(value) ? 'transparent' : value;
}

export function tokenLinks(css: string): ElementStyle {
    const links: ElementStyle = {};

    for (const declaration of css.split(';')) {
        const [key, value] = declaration.split(':').map((part) => part.trim());

        if (
            (key === 'color' || key === 'background-color') &&
            value?.startsWith('var(') &&
            validStyle(key, value)
        ) {
            links[key] = value;
        }
    }

    return links;
}

export function validStyle(key: string, value: unknown): value is string {
    if (typeof value !== 'string') {
        return false;
    }

    if (key === 'color' || key === 'background-color') {
        return /^(?:#[\da-fA-F]{6}|transparent|var\(--[\w-]{1,120}\))$/.test(value);
    }

    if (key === 'width' || key === 'height') {
        return /^(?:fit-content|max-content|100%|auto|\d{1,4}(?:\.\d{1,2})?px)$/.test(value);
    }

    if (key === 'opacity') {
        return /^(?:0(?:\.\d{1,2})?|1)$/.test(value);
    }

    if (key === 'border-radius') {
        return /^\d{1,4}(?:\.\d{1,2})?px(?: \d{1,4}(?:\.\d{1,2})?px){0,3}$/.test(value);
    }

    if (key === 'font-family') {
        return fonts.includes(value);
    }

    if (key === 'font-style') {
        return value === 'normal' || value === 'italic';
    }

    if (key === 'text-align') {
        return alignments.some((alignment) => alignment === value);
    }

    if (key === 'text-decoration-line') {
        return decorations.some((decoration) => decoration === value);
    }

    if (key === 'letter-spacing') {
        return /^-?\d{1,3}(?:\.\d{1,2})?px$/.test(value) && Math.abs(parseFloat(value)) <= 100;
    }

    if (key === 'line-height') {
        return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value) && parseFloat(value) > 0;
    }

    if (key === 'font-weight') {
        return /^[1-9]00$/.test(value);
    }

    if (margins.some((margin) => margin === key)) {
        return /^(?:auto|-?\d{1,4}(?:\.\d{1,2})?px)$/.test(value);
    }

    if (key === 'gap' || key === 'font-size' || dimensions.some((dimension) => dimension === key)) {
        return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value);
    }

    return layoutFields.some(
        (layoutField) =>
            layoutField.property === key && layoutField.options.some(([css]) => css === value),
    );
}

// Only merge simple, unambiguous declarations. Leave complex CSS to the source editor.
export function simpleStyle(text: string): boolean {
    const seen = new Set<string>();

    for (const part of text.split(';')) {
        if (! part.trim()) {
            continue;
        }

        const match = /^\s*([\w-]+)\s*:\s*([\w\s.,%#()/-]+)$/i.exec(part);

        if (! match || part.includes('/*') || seen.has(match[1].toLowerCase())) {
            return false;
        }

        const key = match[1].toLowerCase();

        if (
            [
                'font',
                'margin',
                'padding',
                'background',
                'border-radius',
                'text-decoration',
            ].includes(key) &&
            [...seen].some((name) => name.startsWith(key + '-'))
        ) {
            return false;
        }

        if (key === 'font' && seen.has('line-height')) {
            return false;
        }

        if (key === 'all') {
            return false;
        }

        seen.add(key);
    }

    return true;
}

export function styleEdit(
    insert: number,
    original: StaticStyle | undefined,
    values: Record<string, PropValue>,
): { start: number; end: number; text: string } {
    if (! Object.keys(values).length) {
        throw new Error('Empty style edit.');
    }

    let css = original?.value ?? '';

    for (const [key, value] of Object.entries(values)) {
        if (! validStyle(key, value)) {
            throw new Error('Unsupported style property or value.');
        }

        const re = new RegExp('(^|;)(\\s*' + key + '\\s*:\\s*)([^;]*?)(\\s*)(?=;|$)', 'i');

        if (re.test(css)) {
            css = css.replace(
                re,
                (_, start, prefix, _old, spaces) => start + prefix + value + spaces,
            );
        } else {
            if (css.trim()) {
                css += css.trimEnd().endsWith(';') ? ' ' : '; ';
            }

            css += key + ': ' + value + ';';
        }
    }

    return {
        start: original?.start ?? insert,
        end: original?.end ?? insert,
        text: (original ? '' : ' ') + 'style="' + encode(css) + '"',
    };
}

export function paddingReading(style: ElementStyle, property: string): string | undefined {
    const top = style['padding-top'];
    const right = style['padding-right'];
    const bottom = style['padding-bottom'];
    const left = style['padding-left'];

    if (property === 'padding-inline') {
        const pair = style.direction === 'rtl' ? [right, left] : [left, right];

        return left === right ? left : pair.join(' ');
    }

    if (property === 'padding-block') {
        return top === bottom ? top : [top, bottom].join(' ');
    }

    if (left !== right) {
        return [top, right, bottom, left].join(' ');
    }

    if (top !== bottom) {
        return [top, right, bottom].join(' ');
    }

    return top === right ? top : [top, right].join(' ');
}
