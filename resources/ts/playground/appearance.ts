import type { Layer } from './model.ts';

export const projectSans =
    'Inter, "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Open Sans", "Helvetica Neue", sans-serif';
export const fonts = [
    'Inter',
    'system-ui',
    'Arial',
    'Arial Black',
    'Georgia',
    'Times New Roman',
    'Trebuchet MS',
    'Verdana',
    'Courier New',
    'monospace',
    'serif',
    'sans-serif',
];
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
export type TypeKey = (typeof typeKeys)[number]

export function textStyle(n: Layer): Record<TypeKey, string> {
    return {
        'font-family': n.font,
        'font-weight': String(n.weight),
        'font-size': n.size + 'px',
        'font-style': n.italic ? 'italic' : 'normal',
        'line-height': n.lineHeight ? n.lineHeight + 'px' : '1.2',
        'letter-spacing': (n.spacing ?? 0) + 'px',
        'text-align': n.align,
        'text-decoration-line': n.decoration ?? 'none',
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
            return { align: alignments.find((a) => a === value) ?? 'left' };
        case 'text-decoration-line':
            return { decoration: decorations.find((d) => d === value) ?? 'none' };
    }
}
