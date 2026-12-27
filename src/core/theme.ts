import type { Preview } from './preview.ts';

export interface ColorToken {
    line: number;
    value: string;
    prefix: string;
    suffix: string;
}

export interface Theme {
    usage?: Record<string, string[]>;
    path: string;
    version: string;
    tokens: Record<string, ColorToken>;
}

export function expandHex(value: string): string {
    return value.length === 4
        ? '#' + [...value.slice(1)].map((character) => character + character).join('')
        : value;
}

export function projectTheme(active: Preview[]): { theme?: Theme; reason: string } {
    const first = active[0];

    if (! first) {
        return { reason: 'Reconnect in Project library to review colors.' };
    }

    const reason = active.some((preview) => preview.patchOnly)
        ? 'Penbend cannot save to this source. Colors stay in this design.'
        : '';
    const theme = first.theme;

    if (! theme) {
        return { reason: 'No editable project stylesheet. Colors stay in this draft.' };
    }

    if (
        active.some(
            (preview) =>
                ! preview.version ||
                preview.theme?.path !== theme.path ||
                preview.theme.version !== theme.version,
        )
    ) {
        return { reason: 'Refresh previews before reviewing colors.' };
    }

    const tokens: Theme['tokens'] = {};

    for (const currentPreview of active) {
        Object.assign(tokens, currentPreview.theme?.tokens);
    }

    return { theme: { ...theme, tokens }, reason };
}

export interface TokenChange {
    name: string;
    value: string;
    reason: string;
    previous?: string;
    line?: number;
    before?: string;
    after?: string;
}

export function reviewColors(theme: Theme, overrides: Record<string, string>): TokenChange[] {
    return Object.entries(overrides).map(([name, value]) => {
        const token = theme.tokens[name];

        if (! token) {
            return { name, value, reason: 'Export only' };
        }

        const previous = token.value;

        return {
            name,
            value,
            previous,
            line: token.line,
            before: token.prefix + previous + token.suffix,
            after: token.prefix + value + token.suffix,
            reason: normalizedToken(previous) === normalizedToken(value) ? 'Unchanged' : '',
        };
    });
}

export type TokenKind = 'Typography' | 'Spacing' | 'Radii' | 'Shadows' | 'Sizes';

export interface DesignToken {
    value: string;
    // What the value gives, without links to other tokens. A length is in pixels.
    shown: string;
    kind: TokenKind;
    usage: string[];
}

export function tokenKind(name: string): TokenKind | undefined {
    if (/^--(?:font|text|tracking|leading|type)(?:-|$)/.test(name)) {
        return 'Typography';
    }

    if (/^--(?:spacing|space|gap|padding)(?:-|$)/.test(name)) {
        return 'Spacing';
    }

    if (/^--(?:border-)?radius(?:-|$)/.test(name)) {
        return 'Radii';
    }

    if (/^--(?:box-)?shadow(?:-|$)/.test(name)) {
        return 'Shadows';
    }
}

// The names of a project say where a token belongs. The first group with the name decides.
const fits: [name: RegExp, property: RegExp][] = [
    [/radius|rounded/, /radius$/],
    [/shadow/, /shadow$/],
    [/tracking|letter-spacing/, /^letter-spacing$/],
    [/leading|line-height/, /^line-height$/],
    [/weight/, /^font-weight$/],
    [/^--(?:text|font-size|type|fs)-/, /^font-size$/],
    [/^--(?:font|ease|z)-/, /^$/],
    [/(?:border|outline|stroke|ring).*width/, /^(?:border|outline)-width$/],
    [/(?:container|width|height)/, /^(?:min-|max-)?(?:width|height)$/],
];
const measures =
    /^(?:(?:padding|margin)(?:-\w+)?|(?:row-|column-)?gap|(?:min-|max-)?(?:width|height))$/;

// A token with another name, such as --gutter, is a distance or a size.
export function fitsStyle(name: string, property: string): boolean {
    // Tailwind multiplies the first one. The others, such as --text-md--line-height, are a part of
    // another token.
    if (name === '--spacing' || name.slice(2).includes('--')) {
        return false;
    }

    const group = fits.find(([names]) => names.test(name));

    return (group ? group[1] : measures).test(property);
}

export function tokenLiteral(name: string, value: string): boolean {
    const kind = tokenKind(name);

    if (! kind || ! value || value.length > 240 || /[\r\n]/.test(value)) {
        return false;
    }

    if (kind === 'Shadows') {
        return /^(?:none|(?:inset )?(?:-?(?:\d+(?:\.\d+)?px|0) ){2,4}(?:#[\da-f]{3,8}|rgba?\([\d.,% /]+\)))$/i.test(
            value,
        );
    }

    if (/^--font-(?!size-|weight-)/.test(name)) {
        return /^[a-z][\w -]*(?:, *[a-z][\w -]*)*$/i.test(value);
    }

    if (/weight/.test(name)) {
        return /^[1-9]00$/.test(value);
    }

    if (/leading|line-height/.test(name) && /^\d(?:\.\d+)?$/.test(value)) {
        return true;
    }

    return /^(?:0|(?:\d+|\d*\.\d+)(?:px|rem|em|%))$/.test(value);
}

export function normalizedToken(value: string): string {
    return /^#[\da-f]+$/i.test(value)
        ? expandHex(value).toLowerCase()
        : value.replace(/\s+/g, '').replace(/(^|[^\d])0\./g, '$1.');
}
