import { cssColor, fromChannels, fromHsl } from '../core/color.ts';
import { colorNames } from '../core/colorNames.ts';
import { splitValue } from '../core/paint.ts';

import type { Page, Quad } from '../core/model.ts';

function hslColor(value: string): string | undefined {
    const parts = /^hsla?\(([\d\s.,%/a-z-]+)\)$/i.exec(value)?.[1].split(/[\s,/]+/);

    if (! parts || parts.length < 3) {
        return;
    }

    const [hue, saturation, lightness, alpha = '1'] = parts;
    const channels = fromHsl([
        ((parseFloat(hue) % 360) + 360) % 360,
        parseFloat(saturation) / 100,
        parseFloat(lightness) / 100,
    ]);
    const opacity = parseFloat(alpha) / (alpha.endsWith('%') ? 100 : 1);

    return [...channels, opacity].some(Number.isNaN)
        ? undefined
        : fromChannels([...channels, opacity]);
}

export function fixedColor(value: string): string | undefined {
    const name = value.toLowerCase();

    return colorNames.get(name) ?? hslColor(name) ?? cssColor(name);
}

// A layer takes a hex color or a token of its canvas.
export function layerColor(page: Page, value: string): string | undefined {
    const token = /^var\(--([\w-]+)\)$/.exec(value)?.[1];

    if (token) {
        return Object.hasOwn(page.tokens, token) ? value : undefined;
    }

    return fixedColor(value);
}

// Write each color in a shadow or a gradient in the form that a layer keeps.
export function fixColors(value: string): string {
    return value.replace(/[a-z]+\([^()]*\)|(?<![\w#-])[a-z]+(?![\w(-])/gi, (part) =>
        part.startsWith('var(') ? part : (fixedColor(part) ?? part),
    );
}

// The length in pixels. An em is the size of the text.
export function pixels(value: string, em: number): number | undefined {
    const [, amount, unit] = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem|em)?$/.exec(value) ?? [];
    const factor = { rem: 16, em }[unit] ?? 1;

    return amount === undefined ? undefined : Math.round(Number(amount) * factor * 100) / 100;
}

export function quad(value: string, em: number): Quad | undefined {
    const parts = splitValue(value, ' ').map((part) => pixels(part, em));

    if (! parts.length || parts.length > 4 || parts.some((part) => part === undefined)) {
        return;
    }

    const [top, right = top, bottom = top, left = right] = parts as number[];

    return [top, right, bottom, left];
}

export function trackCount(value: string): { count: number; equal: boolean } | undefined {
    const repeat = /^repeat\(\s*(\d+)\s*,\s*(.+)\)$/.exec(value);
    const tracks = splitValue(repeat?.[2] ?? value, ' ');
    const count = tracks.length * Number(repeat?.[1] ?? 1);

    if (! count || count > 100 || value === 'none' || /auto-fi/.test(value)) {
        return;
    }

    return {
        count,
        equal: tracks.every((track) => /^(?:1fr|minmax\(0(?:px)?,\s*1fr\))$/.test(track)),
    };
}

const lineWidths: Record<string, string> = { thin: '1px', medium: '3px', thick: '5px' };

interface Line {
    width?: number;
    style?: string;
    color?: string;
}

// The parts of a border or an outline, in any order.
export function readLine(value: string, em: number): Line | undefined {
    const line: Line = {};

    for (const part of splitValue(value, ' ')) {
        const width = pixels(lineWidths[part] ?? part, em);

        if (width !== undefined) {
            line.width = width;
        } else if (/^(?:none|hidden|solid|dashed|dotted|double)$/.test(part)) {
            line.style = part;
        } else if (part === 'currentColor' || /^var\(/.test(part) || fixedColor(part)) {
            line.color = part;
        } else {
            return;
        }
    }

    return line;
}
