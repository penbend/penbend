import { cssColor } from './color.ts';
import { encode } from './encode.ts';
import { layoutFields } from './layout.ts';
import { readFilters, readGradient, splitValue } from './paint.ts';
import { alignments, decorations, typeKeys, validFont } from './typography.ts';

import type { PropValue } from './model.ts';

export const dimensions = [
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-radius',
] as const;
const margins = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'] as const;

export const borderKeys = ['border-width', 'border-style', 'border-color'] as const;
export const outlineKeys = [
    'outline-width',
    'outline-style',
    'outline-color',
    'outline-offset',
] as const;
export const effectKeys = [
    'box-shadow',
    'filter',
    'mix-blend-mode',
    'background-image',
    ...outlineKeys,
] as const;
export const imageKeys = ['object-fit', 'object-position', 'aspect-ratio', 'scale'] as const;
export const paintKeys = [
    'background-color',
    'border-radius',
    'opacity',
    'color',
    ...typeKeys,
    ...borderKeys,
    ...effectKeys,
] as const;

export const detailedStyles = [
    'min-width',
    'max-width',
    'min-height',
    'max-height',
    'grid-template-columns',
    'grid-template-rows',
    ...borderKeys,
    ...effectKeys,
    ...imageKeys,
    'overflow',
] as const;

// Layout choices and free-form fields can edit the same CSS property.
export const styleKeys = [
    ...new Set([
        ...detailedStyles,
        ...dimensions,
        ...margins,
        'opacity',
        'visibility',
        ...layoutFields.map((layoutField) => layoutField.property),
        'direction',
        'gap',
        'row-gap',
        'column-gap',
        'width',
        'height',
        'color',
        'background-color',
        ...typeKeys,
    ] as const),
];

export type ElementStyle = Partial<Record<(typeof styleKeys)[number], string>>;

export interface StaticStyle {
    start: number;
    end: number;
    value: string;
}

// Safari private windows can perturb sampled pixels. Read the CSSOM channels directly.
export function computedColor(value: string): string {
    const hex = cssColor(value) ?? value;

    return /^#.{6}00$/.test(hex) ? 'transparent' : hex;
}

// The design keeps the value of a style that is not visible now, so it can come back.
const off = 'off:';

export function hiddenKey(key: string): string {
    return off + key;
}

export function isHiddenKey(key: string): boolean {
    return key.startsWith(off);
}

export const blendModes = [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
] as const;
export const lineStyles = ['solid', 'dashed', 'dotted', 'double'] as const;
export const fits = ['cover', 'contain', 'fill', 'none', 'scale-down'] as const;

// These properties have a short list of words.
const words: Record<string, readonly string[]> = {
    'mix-blend-mode': blendModes,
    'object-fit': fits,
    'border-style': [...lineStyles, 'none', 'hidden'],
    'outline-style': [...lineStyles, 'none', 'auto'],
    visibility: ['visible', 'hidden'],
};
const colorValue =
    /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|transparent|currentColor|var\(--[\w-]+\))$/i;
const shadow =
    /^(?:inset )?(?:-?(?:\d+(?:\.\d+)?(?:px|em|rem)|0) ){2,4}(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|rgba?\([\d., %/]+\)|var\(--[\w-]+\)|currentColor)$/i;

// CSS leaves out equal sides: top, right, bottom, left.
function sides(value = ''): string[] {
    const [top, right = top, bottom = top, left = right] = value.split(/ (?![^(]*\))/);

    return [top, right, bottom, left];
}

// Every side has a color and a style, also a side without a border.
export function borderValue(
    style: ElementStyle,
    key: 'border-color' | 'border-style',
): string | undefined {
    const widths = sides(style['border-width']);
    const values = new Set(sides(style[key]).filter((_, side) => parseFloat(widths[side]) > 0));

    return values.size === 1 ? [...values][0] : undefined;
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

// A measure can be a token of the project.
const tokenLink = /^var\(--[\w-]{1,120}\)$/;
const takesToken =
    /^(?:(?:padding|margin)-\w+|(?:row-|column-)?gap|border-radius|(?:min-|max-)?(?:width|height)|font-size|font-weight|line-height|letter-spacing|box-shadow|(?:border|outline)-width|opacity)$/;

export function validStyle(key: string, value: unknown): value is string {
    if (typeof value !== 'string') {
        return false;
    }

    if (tokenLink.test(value) && takesToken.test(key)) {
        return true;
    }

    if (key === 'color' || key === 'background-color') {
        return /^(?:#[\da-f]{6}|#[\da-f]{8}|transparent|var\(--[\w-]{1,120}\))$/i.test(value);
    }

    if (key in words) {
        return words[key].includes(value);
    }

    if (/^(min-|max-)?(width|height)$/.test(key)) {
        return (
            /^(?:fit-content|max-content|min-content|100%|auto|0|\d{1,4}(?:\.\d{1,3})?(?:px|em|rem|%|vw|vh|dvh|svh|ch))$/.test(
                value,
            ) ||
            (key.startsWith('max-') && value === 'none')
        );
    }

    if (key === 'overflow') {
        return /^(auto|visible|hidden|clip|scroll)$/.test(value);
    }

    if (key === 'border-width' || key === 'outline-width') {
        return /^(?:(?:0|\d{1,3}(?:\.\d+)?(?:px|rem|em))(?: (?=\d)|$)){1,4}$/.test(value);
    }

    if (key === 'outline-offset') {
        return /^(?:0|-?\d{1,3}(?:\.\d+)?px)$/.test(value);
    }

    if (key === 'object-position') {
        return /^(?:(?:left|center|right|top|bottom|-?\d{1,3}(?:\.\d+)?%|0)(?: (?=[a-z\d-])|$)){1,2}$/.test(
            value,
        );
    }

    if (key === 'aspect-ratio') {
        return /^(?:auto|\d{1,5}(?:\.\d+)?(?: \/ \d{1,5}(?:\.\d+)?)?)$/.test(value);
    }

    if (key === 'scale') {
        return /^(?:none|-?\d{1,2}(?:\.\d+)?(?: -?\d{1,2}(?:\.\d+)?)?)$/.test(value);
    }

    if (key === 'background-image') {
        return value === 'none' || (value.length <= 1000 && !! readGradient(value));
    }

    if (key === 'border-color' || key === 'outline-color') {
        return colorValue.test(value);
    }

    if (key === 'filter') {
        return value === 'none' || (value.length <= 256 && !! readFilters(value)?.length);
    }

    if (key === 'box-shadow') {
        return (
            value === 'none' ||
            (value.length <= 1000 && splitValue(value, ',').every((part) => shadow.test(part)))
        );
    }

    if (key === 'grid-template-columns' || key === 'grid-template-rows') {
        if (value.length > 180 || /repeat\(\s*\d{3,}/.test(value)) {
            return false;
        }

        const tokens = value.match(
            /(?:\d+(?:\.\d+)?(?:fr|px|em|rem|%|vh|vw)?|auto-fit|auto-fill|auto|min-content|max-content|minmax\(|repeat\(|[ ,)])/g,
        );

        return value === 'none' || value === 'subgrid' || tokens?.join('') === value;
    }

    if (key === 'opacity') {
        return /^(?:0(?:\.\d{1,2})?|1)$/.test(value);
    }

    if (key === 'border-radius') {
        return /^\d{1,4}(?:\.\d{1,2})?px(?: \d{1,4}(?:\.\d{1,2})?px){0,3}$/.test(value);
    }

    if (key === 'font-family') {
        return validFont(value);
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
        if (/^\d{1,2}(?:\.\d{1,3})?$/.test(value)) {
            return Number(value) > 0;
        }

        return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value) && parseFloat(value) > 0;
    }

    if (key === 'font-weight') {
        return /^[1-9]00$/.test(value);
    }

    if (margins.some((margin) => margin === key)) {
        return /^(?:auto|-?\d{1,4}(?:\.\d{1,2})?px)$/.test(value);
    }

    if (key === 'gap' || key === 'row-gap' || key === 'column-gap') {
        return /^\d{1,4}(?:\.\d{1,2})?px$/.test(value);
    }

    if (key === 'font-size' || dimensions.some((dimension) => dimension === key)) {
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

        const font = /^\s*font-family\s*:\s*(.+)$/i.exec(part);

        if (font && validFont(font[1]) && ! seen.has('font-family') && ! seen.has('font')) {
            seen.add('font-family');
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

// Four equal sides are one padding in the code, except when the code already has a side.
export function joinSides(
    values: Record<string, PropValue>,
    css: string = '',
): Record<string, PropValue> {
    let joined = values;

    for (const kind of ['padding', 'margin']) {
        const sides = ['top', 'right', 'bottom', 'left'].map((side) => kind + '-' + side);
        const value = values[sides[0]];

        if (
            value !== undefined &&
            sides.every((side) => values[side] === value) &&
            ! css.includes(kind + '-')
        ) {
            const others = Object.entries(joined).filter(([key]) => ! sides.includes(key));
            joined = { ...Object.fromEntries(others), [kind]: value };
        }
    }

    return joined;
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

    if (! Object.entries(values).every(([key, value]) => validStyle(key, value))) {
        throw new Error('Unsupported style property or value.');
    }

    for (const [key, value] of Object.entries(joinSides(values, css))) {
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
