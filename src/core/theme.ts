import type { Preview } from '../editor/preview/session.ts';

export type ColorToken = { line: number; value: string; prefix: string; suffix: string }
export type Theme = {
    design?: Record<string, DesignToken>
    usage?: Record<string, string[]>
    path: string
    version: string
    tokens: Record<string, ColorToken>
}

export function expandHex(value: string) {
    return value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value;
}

export function projectTheme(active: Preview[]) {
    const first = active[0];
    if (! first) return { reason: 'Reconnect in Project library to review colors.' };
    const reason = active.some((p) => ! p.writable)
        ? 'Read-only connection. Reconnect with --write to apply colors.'
        : '';
    const theme = first.theme;
    if (! theme) return { reason: 'No editable project stylesheet. Colors stay in this draft.' };
    if (
        active.some(
            (p) => ! p.version || p.theme?.path !== theme.path || p.theme.version !== theme.version,
        )
    )
        return { reason: 'Refresh previews before reviewing colors.' };
    const tokens: Theme['tokens'] = {};
    for (const p of active) Object.assign(tokens, p.theme?.tokens);
    return { theme: { ...theme, tokens }, reason };
}

export function reviewColors(theme: Theme, overrides: Record<string, string>) {
    return Object.entries(overrides).map(([name, value]) => {
        const token = theme.tokens[name];
        if (! token) return { name, value, reason: 'Export only' };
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

export type TokenKind = 'Typography' | 'Spacing' | 'Radii' | 'Shadows'
export type DesignToken = { value: string; kind: TokenKind; usage: string[] }
export function tokenKind(name: string): TokenKind | undefined {
    if (/^--(?:font|text|tracking|leading|type)(?:-|$)/.test(name)) return 'Typography';
    if (/^--(?:spacing|space|gap|padding)(?:-|$)/.test(name)) return 'Spacing';
    if (/^--(?:border-)?radius(?:-|$)/.test(name)) return 'Radii';
    if (/^--(?:box-)?shadow(?:-|$)/.test(name)) return 'Shadows';
}
export function tokenLiteral(name: string, value: string) {
    const kind = tokenKind(name);
    if (! kind || ! value || value.length > 240 || /[\r\n]/.test(value)) return false;
    if (kind === 'Shadows')
        return /^(?:none|(?:inset )?(?:-?(?:\d+(?:\.\d+)?px|0) ){2,4}(?:#[\da-f]{3,8}|rgba?\([\d.,% /]+\)))$/i.test(
            value,
        );
    if (/^--font-(?!size-|weight-)/.test(name)) return /^[a-z][\w -]*(?:, *[a-z][\w -]*)*$/i.test(value);
    if (/weight/.test(name)) return /^[1-9]00$/.test(value);
    if (/leading|line-height/.test(name) && /^\d(?:\.\d+)?$/.test(value)) return true;
    return /^(?:0|(?:\d+|\d*\.\d+)(?:px|rem|em|%))$/.test(value);
}
export function normalizedToken(value: string) {
    return /^#[\da-f]+$/i.test(value)
        ? expandHex(value).toLowerCase()
        : value.replace(/\s+/g, '').replace(/(^|[^\d])0\./g, '$1.');
}
