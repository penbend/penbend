import postcss from 'postcss';

import { validLayerStyles } from '../core/layerStyle.ts';
import { readFilters, readShadows, splitValue, writeFilters, writeShadows } from '../core/paint.ts';
import { decorations, validFont } from '../core/typography.ts';
import { fixColors, layerColor, pixels, quad, readLine, trackCount } from './cssValues.ts';

import type { Layer, Page, Quad } from '../core/model.ts';

// The text styles that an element gives to the elements inside it.
export interface TextCss {
    color?: string;
    font?: string;
    weight?: number;
    size: number;
    align?: Layer['align'];
    italic?: boolean;
    decoration?: Layer['decoration'];
    // A number without a unit follows the size of each text.
    lineHeight?: { value: number; relative: boolean };
    spacing?: number;
}

// What an inline style means for a layer.
export interface ElementCss {
    text: TextCss;
    display?: 'none' | 'inline' | 'block' | 'row' | 'column' | 'grid';
    // The fields of a layer with the same names.
    fields: Partial<Layer>;
    // Goes through layerPatch, as a style from the inspector.
    styles: Record<string, string>;
    grows: boolean;
    nowrap: boolean;
    // The declarations that a layer cannot keep.
    left: string[];
    // The declarations that became something close.
    changed: string[];
}

const sides = ['top', 'right', 'bottom', 'left'];

// These values are what a layer does without them.
const neutral: Record<string, RegExp> = {
    'align-self': /^auto$/,
    animation: /^none$/,
    appearance: /^none$/,
    'box-sizing': /^border-box$/,
    cursor: /^(?:auto|default)$/,
    float: /^none$/,
    'flex-shrink': /^[\d.]+$/,
    'list-style': /^none$/,
    'max-height': /^none$/,
    'max-width': /^(?:none|100%)$/,
    'min-height': /^(?:0(?:px)?|auto)$/,
    'min-width': /^(?:0(?:px)?|auto)$/,
    order: /^0$/,
    overflow: /^visible$/,
    position: /^(?:static|relative)$/,
    'text-transform': /^none$/,
    transform: /^none$/,
    transition: /^none$/,
    visibility: /^visible$/,
    'white-space': /^(?:normal|pre-wrap|pre-line|break-spaces)$/,
    'z-index': /^auto$/,
};

// CSS has more names for the same place.
const places: Record<string, string> = {
    start: 'flex-start',
    left: 'flex-start',
    end: 'flex-end',
    right: 'flex-end',
    normal: 'stretch',
};

interface Border {
    widths: Quad;
    style?: string;
    color?: string;
}

type Reader = (value: string, name: string) => boolean | 'changed';

export function readCss(page: Page, source: string, inherited: TextCss): ElementCss {
    const text = { ...inherited };
    const fields: Partial<Layer> = {};
    const result: ElementCss = {
        text,
        fields,
        styles: {},
        grows: false,
        nowrap: false,
        left: [],
        changed: [],
    };
    const border: Border = { widths: [0, 0, 0, 0] };
    const padding: Quad = [0, 0, 0, 0];
    let direction: 'row' | 'column' = 'row';

    function length(
        key: 'gap' | 'rowGap' | 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight',
    ): (value: string) => boolean {
        return (value) => {
            const amount = pixels(value, text.size);

            if (amount === undefined || amount < 0 || amount > 10000) {
                return false;
            }

            fields[key] = amount;

            return true;
        };
    }

    function dimension(key: 'w' | 'h', mode: 'widthMode' | 'heightMode'): Reader {
        return (value) => {
            const amount = pixels(value, text.size);

            if (amount !== undefined) {
                Object.assign(fields, { [key]: amount, [mode]: 'fixed' });

                return amount >= 1 && amount <= 10000;
            }

            if (/^(?:fit-content|max-content|min-content)$/.test(value)) {
                fields[mode] = 'hug';
            } else if (/^[\d.]+%$/.test(value)) {
                fields[mode] = 'fill';
            }

            return /^[\d.]+%$/.test(value) && value !== '100%'
                ? 'changed'
                : ! /\d/.test(value) || value === '100%';
        };
    }

    function setSides(target: Quad, positions: number[], value: string): boolean {
        const amounts = quad(value, text.size);

        if (! amounts || amounts.some((amount) => amount < 0 || amount > 10000)) {
            return false;
        }

        // One value for both sides, or a value for each side.
        const [first, second] = amounts;
        positions.forEach((position, index) => {
            const pair = index ? second : first;
            target[position] = positions.length === 4 ? amounts[index] : pair;
        });

        return true;
    }

    function setLine(positions: number[], value: string): boolean {
        const line = readLine(value, text.size);

        if (! line) {
            return false;
        }

        const none = ! line.style || line.style === 'none' || line.style === 'hidden';

        for (const position of positions) {
            border.widths[position] = none ? 0 : (line.width ?? 3);
        }

        if (! none) {
            border.style = line.style;
            border.color = line.color ?? 'currentColor';
        }

        return true;
    }

    function keep(key: string, value: string | undefined): boolean {
        if (value === undefined || ! validLayerStyles({ [key]: value })) {
            return false;
        }

        result.styles[key] = value;

        return true;
    }

    function place(key: 'items' | 'justify', words: RegExp): Reader {
        return (value) => {
            const word = places[value] ?? value;

            if (! words.test(word)) {
                return false;
            }

            Object.assign(fields, { [key]: word });

            return true;
        };
    }

    const items = place('items', /^(?:flex-start|center|flex-end|stretch)$/);
    const justify = place(
        'justify',
        /^(?:flex-start|center|flex-end|space-between|space-around|space-evenly)$/,
    );

    function tracks(key: 'columns' | 'rows'): Reader {
        return (value) => {
            const count = trackCount(value);

            if (count) {
                fields[key] = count.count;
            }

            return !! count?.equal;
        };
    }

    function span(key: 'columnSpan' | 'rowSpan'): Reader {
        return (value) => {
            const count = /^span (\d{1,2})$/.exec(value)?.[1];

            if (count) {
                fields[key] = Number(count);
            }

            return !! count;
        };
    }

    const effect: Reader = (value, name) => keep(name, fixColors(value));

    // Each function gives false when a layer cannot keep the value.
    const readers: Record<string, Reader> = {
        color(value) {
            text.color = layerColor(page, value) ?? text.color;

            return layerColor(page, value) !== undefined;
        },
        'font-family'(value) {
            const valid = validFont(value);
            text.font = valid ? value : text.font;

            return valid;
        },
        'font-weight'(value) {
            const weight = Number({ bold: 700, normal: 400 }[value] ?? value);
            const valid = Number.isInteger(weight) && weight >= 1 && weight <= 1000;
            text.weight = valid ? weight : text.weight;

            return valid;
        },
        'font-style'(value) {
            text.italic = value === 'italic' || value === 'oblique';

            return text.italic || value === 'normal';
        },
        'line-height'(value) {
            const relative = /^[\d.]+%?$/.test(value);
            const amount = relative
                ? parseFloat(value) / (value.endsWith('%') ? 100 : 1)
                : pixels(value, text.size);

            if (value === 'normal') {
                delete text.lineHeight;
            } else if (amount) {
                text.lineHeight = { value: amount, relative };
            }

            return !! amount || value === 'normal';
        },
        'letter-spacing'(value) {
            const amount = value === 'normal' ? 0 : pixels(value, text.size);
            const valid = amount !== undefined && Math.abs(amount) <= 100;
            text.spacing = valid ? amount : text.spacing;

            return valid;
        },
        'text-align'(value) {
            const align = { start: 'left', end: 'right' }[value] ?? value;
            const valid = align === 'left' || align === 'center' || align === 'right';
            text.align = valid ? align : text.align;

            return valid;
        },
        'text-decoration'(value) {
            const [word, ...others] = splitValue(value, ' ');
            const line = decorations.find((name) => name === word);
            text.decoration = line ?? text.decoration;

            return line !== undefined && ! others.length;
        },
        display(value) {
            const display = value.replace(/^inline-/, '');

            if (display === 'flex') {
                result.display = direction;
            } else if (['none', 'inline', 'block', 'grid'].includes(display)) {
                result.display = display as ElementCss['display'];
            }

            return result.display !== undefined;
        },
        'flex-direction'(value) {
            direction = value.startsWith('column') ? 'column' : 'row';

            if (result.display === 'row' || result.display === 'column') {
                result.display = direction;
            }

            return value === direction;
        },
        'flex-wrap'(value) {
            fields.wrap = value.startsWith('wrap');

            return value === 'wrap' || value === 'nowrap';
        },
        flex(value) {
            const [grow] = splitValue(value, ' ');
            result.grows = value === 'auto' || Number(grow) > 0;

            return /^(?:none|auto|initial|[\d.]+(?: [\d.]+)?(?: (?:0|0%|0px|auto))?)$/.test(value);
        },
        'flex-grow'(value) {
            result.grows = Number(value) > 0;

            return /^[\d.]+$/.test(value);
        },
        'align-items': items,
        'justify-content': justify,
        'place-items'(value) {
            // The columns of a layer are equal, so only their content moves.
            return items(splitValue(value, ' ')[0], '');
        },
        'place-content'(value) {
            const parts = splitValue(value, ' ');

            return justify(parts[1] ?? parts[0], '');
        },
        gap(value) {
            const parts = splitValue(value, ' ');
            const valid = length('gap')(parts[1] ?? parts[0]);

            return parts[1] && parts[1] !== parts[0] ? length('rowGap')(parts[0]) && valid : valid;
        },
        'row-gap'(value) {
            // A column has only this gap.
            return length('rowGap')(value) && (direction === 'row' || length('gap')(value));
        },
        'column-gap': length('gap'),
        'grid-template-columns': tracks('columns'),
        'grid-template-rows': tracks('rows'),
        'grid-column': span('columnSpan'),
        'grid-row': span('rowSpan'),
        width: dimension('w', 'widthMode'),
        height: dimension('h', 'heightMode'),
        'min-width': length('minWidth'),
        'max-width': length('maxWidth'),
        'min-height': length('minHeight'),
        'max-height': length('maxHeight'),
        padding: (value) => setSides(padding, [0, 1, 2, 3], value),
        'padding-block': (value) => setSides(padding, [0, 2], value),
        'padding-inline': (value) => setSides(padding, [3, 1], value),
        border: (value) => setLine([0, 1, 2, 3], value),
        'border-width'(value) {
            return setSides(border.widths, [0, 1, 2, 3], value);
        },
        'border-style'(value) {
            const valid = readLine(value, 0)?.style === value;

            if (! valid || value === 'none' || value === 'hidden') {
                border.widths = [0, 0, 0, 0];
            }

            border.style = valid ? value : border.style;

            return valid;
        },
        'border-color'(value) {
            const valid = readLine(value, 0)?.color === value;
            border.color = valid ? value : border.color;

            return valid;
        },
        'border-radius'(value) {
            // Half of the size makes a round end, and more than that changes nothing.
            const corners = quad(value.replace(/\b(?:50|100)%/g, '9999px'), text.size);

            if (! corners || corners.some((corner) => corner < 0)) {
                return false;
            }

            const radii = corners.map((corner) => Math.min(corner, 9999) + 'px');
            result.styles['border-radius'] = radii.join(' ');

            return true;
        },
        background(value) {
            const color = layerColor(page, value === 'none' ? 'transparent' : value);
            const gradient = value.includes('gradient(') && fixColors(value);
            fields.fill = color ?? fields.fill;

            return color !== undefined || (!! gradient && keep('background-image', gradient));
        },
        'background-image': effect,
        opacity(value) {
            const amount = parseFloat(value) / (value.endsWith('%') ? 100 : 1);
            const valid = amount >= 0 && amount <= 1;
            fields.opacity = valid ? Math.round(amount * 100) : fields.opacity;

            return valid;
        },
        visibility(value) {
            fields.hidden = value === 'hidden';

            return value === 'hidden';
        },
        'box-shadow'(value) {
            const shadows = readShadows(
                fixColors(
                    value.replace(
                        /(?<![\w.])(-?[\d.]+)r?em\b/g,
                        (part) => pixels(part, text.size) + 'px',
                    ),
                ),
            );

            return keep('box-shadow', shadows && writeShadows(shadows));
        },
        filter(value) {
            const filters = value === 'none' ? [] : readFilters(value);

            return keep('filter', filters && writeFilters(filters));
        },
        outline(value) {
            const line = readLine(value, text.size);
            const color = line && layerColor(page, line.color ?? text.color ?? '#000000');

            if (! line || ! color) {
                return false;
            }

            const shown = line.style && line.style !== 'none';

            return (
                ! shown ||
                (keep('outline-width', (line.width ?? 3) + 'px') &&
                    keep('outline-style', line.style) &&
                    keep('outline-color', color))
            );
        },
        'white-space'(value) {
            result.nowrap = value === 'nowrap' || value === 'pre';

            return result.nowrap;
        },
    };
    readers['background-color'] = readers.background;
    readers['text-decoration-line'] = readers['text-decoration'];
    sides.forEach((side, index) => {
        readers['padding-' + side] = (value) => setSides(padding, [index], value);
        readers['border-' + side] = (value) => setLine([index], value);
        readers['border-' + side + '-width'] = (value) => setSides(border.widths, [index], value);
    });

    const declarations = parseCss(source, result.left);
    // The other sizes can depend on the size of the text.
    const size = declarations.findLast(([key]) => key === 'font-size');

    if (size) {
        const amount = pixels(size[1].replace(/%$/, 'em'), inherited.size);
        const factor = size[1].endsWith('%') ? 100 : 1;

        if (amount && amount / factor >= 1 && amount / factor <= 1024) {
            text.size = amount / factor;
        } else {
            result.left.push(size.join(': '));
        }
    }

    for (const [key, value] of declarations) {
        const isMargin = /^margin(?:-|$)/.test(key);

        if (
            key === 'font-size' ||
            neutral[key]?.test(value) ||
            /^(?:inherit|initial|unset|revert)$/.test(value) ||
            (isMargin && /^(?:0(?:px)?\s*)+$/.test(value))
        ) {
            continue;
        }

        const kept = Object.hasOwn(readers, key) ? readers[key](value, key) : effect(value, key);

        if (kept === 'changed') {
            result.changed.push(key + ': ' + value + ' became fill');
        } else if (! kept) {
            result.left.push(key + ': ' + value);
        }
    }

    if (padding.some(Boolean)) {
        const same = padding.every((side) => side === padding[0]);
        Object.assign(
            fields,
            same ? { padding: padding[0] } : { padding: Math.max(...padding), insets: padding },
        );
    }

    if (border.widths.some(Boolean)) {
        const value = border.color ?? 'currentColor';
        const color =
            value === 'currentColor' ? (text.color ?? '#000000') : layerColor(page, value);
        result.styles['border-width'] = border.widths.map((width) => width + 'px').join(' ');
        result.styles['border-color'] = color ?? '#000000';
        result.styles['border-style'] = border.style ?? 'solid';

        if (! color) {
            result.left.push('border-color: ' + value);
        }
    }

    return result;
}

function parseCss(source: string, left: string[]): [string, string][] {
    let nodes: postcss.ChildNode[];

    try {
        nodes = postcss.parse('x{' + source + '}').nodes;
    } catch {
        left.push('style');

        return [];
    }

    const [rule, ...others] = nodes;

    if (others.length || rule?.type !== 'rule') {
        left.push('style');

        return [];
    }

    return rule.nodes.flatMap((node): [string, string][] => {
        if (node.type === 'decl') {
            return [[node.prop.toLowerCase(), node.value.trim().replace(/\s+/g, ' ')]];
        }

        if (node.type !== 'comment') {
            left.push('style');
        }

        return [];
    });
}
