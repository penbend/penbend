import type { Layer } from './model.ts';

// These values also reach generated Vue styles and JSX template strings.
// Accept font names, fallback stacks and token references, never arbitrary CSS.
export function validFont(value: unknown): value is string {
    if (typeof value !== 'string' || value.length > 240 || /[\r\n\0]/.test(value)) {
        return false;
    }

    return value.split(',').every((part) => {
        const name = part.trim();

        return /^(?:var\(--[\w-]+\)|-?[\p{L}_][\p{L}\p{N}_-]*(?: +-?[\p{L}_][\p{L}\p{N}_-]*)*|'[\p{L}\p{N}_ .-]+'|"[\p{L}\p{N}_ .-]+")$/u.test(
            name,
        );
    });
}

export function family(value: string): string {
    return value
        .split(',')[0]
        .trim()
        .replace(/^['"]|['"]$/g, '');
}

export const alignments = ['left', 'center', 'right'] as const;
export const decorations = ['none', 'underline', 'line-through'] as const;
export const typeKeys = [
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'line-height',
    'letter-spacing',
    'text-align',
    'text-decoration-line',
] as const;

export type TypeKey = (typeof typeKeys)[number];

export function textStyle(layer: Layer): Record<TypeKey, string> {
    return {
        'font-family': layer.font,
        'font-weight': String(layer.weight),
        'font-size': layer.size + 'px',
        'font-style': layer.italic ? 'italic' : 'normal',
        'line-height': layer.lineHeight ? layer.lineHeight + 'px' : '1.2',
        'letter-spacing': (layer.spacing ?? 0) + 'px',
        'text-align': layer.align,
        'text-decoration-line': layer.decoration ?? 'none',
    };
}

export function typePatch(key: TypeKey, value: string): Partial<Layer> {
    switch (key) {
        case 'font-family':
            return { font: value };
        case 'font-size':
            return { size: parseFloat(value) };
        case 'font-weight':
            return { weight: Number(value) };
        case 'font-style':
            return { italic: value === 'italic' };
        case 'line-height':
            return { lineHeight: parseFloat(value) || 0 };
        case 'letter-spacing':
            return { spacing: parseFloat(value) || 0 };
        case 'text-align':
            return { align: alignments.find((alignment) => alignment === value) ?? 'left' };
        case 'text-decoration-line':
            return { decoration: decorations.find((decoration) => decoration === value) ?? 'none' };
    }
}

// The place of a font file in the order in which a browser takes one for a text. The weight of the
// file is one number or a range.
export function weightRank(file: string, weight: number): number {
    const [low, high = low] = file
        .replace('normal', '400')
        .replace('bold', '700')
        .split(' ')
        .map(Number);

    if (low <= weight && weight <= high) {
        return 0;
    }

    const isHeavier = low > weight;
    const distance = isHeavier ? low - weight : weight - high;

    // A normal text first takes a medium file, then a lighter one, and then a heavier one.
    if (weight >= 400 && weight <= 500) {
        if (isHeavier) {
            return low <= 500 ? distance : 2000 + distance;
        }

        return 1000 + distance;
    }

    // A light text prefers lighter files, and a heavy text prefers heavier ones.
    return isHeavier === weight > 500 ? distance : 1000 + distance;
}
