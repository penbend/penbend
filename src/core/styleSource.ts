import { validStyle } from './elementStyle.ts';
import { tokenLiteral } from './theme.ts';

export interface StyleSource {
    origin: string;
    path: string;
    version: string;
    line: number;
    selector: string;
    scope: string;
    property: string;
    value: string;
    reason?: string;
    uses?: string[];
}

export function colorLiteral(value: string): boolean {
    return /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:oklch|oklab|rgba?|hsla?)\([\d., %/+-]+\)|transparent|currentColor)$/i.test(
        value,
    );
}

export function supportedDeclaration(name: string, value: string): boolean {
    if (typeof value !== 'string' || value.length > 256 || /[\r\n;{}<>"'\\]/.test(value)) {
        return false;
    }

    if (name.startsWith('--')) {
        return colorLiteral(value) || tokenLiteral(name, value);
    }

    if (['background', 'background-color', 'border-color', 'color'].includes(name)) {
        return colorLiteral(value);
    }

    if (/^(margin|padding|gap)(-(left|right|top|bottom|inline|block))?$/.test(name)) {
        return (
            value.split(/ +/).length <= 4 &&
            value
                .split(/ +/)
                .every(
                    (part) =>
                        /^(?:0|-?(?:\d+|\d*\.\d+)(?:px|em|rem|%|vw|vh))$/.test(part) ||
                        (part === 'auto' && name.startsWith('margin')),
                )
        );
    }

    if (name === 'border') {
        return /^(?:none|0|\d+(?:px|em|rem) (?:solid|dashed|dotted|double) #[\da-f]{3,8})$/i.test(
            value,
        );
    }

    return validStyle(name, value);
}

export interface TokenTrace {
    chain: StyleSource[];
    target?: StyleSource;
    reason?: string;
    uses: string[];
}

export function themeScope(source: StyleSource): string {
    return source.selector.startsWith('@theme') ? ':root' : source.selector;
}

export function traceToken(tokens: StyleSource[], name: string, scope: string): TokenTrace {
    const chain: StyleSource[] = [];
    const sites = new Set<string>();
    const visited = new Set<string>();
    let key = name;

    while (! visited.has(key)) {
        visited.add(key);
        const candidates = tokens.filter((token) => token.property === key);
        const scoped = candidates.filter((token) => themeScope(token) === scope);
        const matches = scoped.length
            ? scoped
            : candidates.filter((token) => themeScope(token) === ':root');

        if (matches.length !== 1) {
            return {
                chain,
                reason: matches.length ? 'ambiguousToken' : 'missingToken',
                uses: [...sites],
            };
        }

        const token = matches[0];
        chain.push(token);

        for (const site of token.uses ?? []) {
            sites.add(site);
        }

        const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(token.value);

        if (! alias || token.reason) {
            return { chain, target: token, reason: token.reason, uses: [...sites] };
        }

        key = alias[1];
    }

    return { chain, reason: 'tokenCycle', uses: [...sites] };
}
