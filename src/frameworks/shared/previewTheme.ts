import { cssColor } from '../../core/color.ts';
import { type DesignToken, normalizedToken, type Theme, tokenKind } from '../../core/theme.ts';
import { lengthOf } from '../../core/utilities.ts';
import { hash } from './project.ts';
import { readTheme, tokenUsage } from './theme.ts';

import type { AtRule, Root, Rule } from 'postcss';

// The values of each token on the root of the page, in the order of the stylesheet. A media query
// can give another value, but not for each page.
function rootTokens(compiled: Root): Map<string, string[]> {
    const tokens = new Map<string, string[]>();
    compiled.walkRules((rule) => {
        if (! rule.selectors.includes(':root') || isConditional(rule)) {
            return;
        }

        for (const declaration of rule.nodes) {
            if (declaration.type === 'decl' && /^--[a-zA-Z0-9_-]+$/.test(declaration.prop)) {
                const values = tokens.get(declaration.prop) ?? [];
                tokens.set(declaration.prop, [...values, declaration.value.trim()]);
            }
        }
    });

    return tokens;
}

function isConditional(rule: Rule): boolean {
    for (let parent = rule.parent; parent?.type === 'atrule'; parent = parent.parent) {
        if (! ['layer', 'supports', 'theme'].includes((parent as AtRule).name)) {
            return true;
        }
    }

    return false;
}

// A token can use other tokens, as a whole or in a function. The last value that is a color counts.
function resolveTokens(tokens: Map<string, string[]>): {
    colors: Record<string, string>;
    textOf: (name: string) => string;
} {
    const known = new Map<string, string | undefined>();

    function read(value: string, path: string[]): string {
        return value.replace(
            /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g,
            (whole, name: string, fallback?: string) => {
                if (path.includes(name)) {
                    return whole;
                }

                const values = tokens.get(name) ?? (fallback === undefined ? [] : [fallback]);

                const last = values.at(-1);

                return colorOf(name, path) ?? (last ? read(last, [...path, name]) : whole);
            },
        );
    }

    function colorOf(name: string, path: string[]): string | undefined {
        if (! known.has(name)) {
            const next = [...path, name];
            const colors = (tokens.get(name) ?? []).map((value) => cssColor(read(value, next)));
            known.set(name, colors.findLast(Boolean));
        }

        return known.get(name);
    }

    const colors = Object.fromEntries(
        [...tokens.keys()].flatMap((name) => {
            const color = colorOf(name, []);

            return color ? [[name, color]] : [];
        }),
    );

    return { colors, textOf: (name) => read(tokens.get(name)!.at(-1)!, [name]) };
}

export function previewTheme(
    compiled: Root,
    references: Map<string, string>,
    own: Set<string>,
    css?: string,
    styleText?: string,
): {
    colors: Record<string, string>;
    palette: Record<string, string>;
    measures: Record<string, DesignToken>;
    theme?: Theme;
} {
    const tokens = rootTokens(compiled);
    const { colors: all, textOf } = resolveTokens(tokens);
    const known = Object.entries(all);
    const colors = Object.fromEntries(known.filter(([name]) => own.has(name)));
    const palette = Object.fromEntries(known.filter(([name]) => ! own.has(name)));
    const usage = tokenUsage(compiled, references);
    const measures: Record<string, DesignToken> = {};
    let theme: Theme | undefined;

    for (const [name, values] of tokens) {
        const value = values.at(-1)!;

        if (! own.has(name) || colors[name] || value.length > 240) {
            continue;
        }

        const text = textOf(name);
        const pixels = lengthOf(text, { rem: 16 });
        const isLength = Number.isFinite(pixels) && pixels !== 0;
        const kind = tokenKind(name) ?? (isLength ? 'Sizes' : undefined);
        const shown = isLength ? Number(pixels.toFixed(2)) + 'px' : text;

        if (kind) {
            measures[name] = { value, shown, kind, usage: usage[name] ?? [] };
        }
    }

    if (css && styleText !== undefined) {
        try {
            const editable = readTheme(styleText, true);

            for (const [name, token] of Object.entries(editable)) {
                const found = colors[name] ?? measures[name]?.value;

                if (! found || normalizedToken(token.value) !== normalizedToken(found)) {
                    delete editable[name];
                }
            }

            theme = { path: css, version: hash(styleText), tokens: editable, usage };
        } catch {
            /* Custom syntax can still preview without token writeback. */
        }
    }

    return { colors, palette, measures, theme };
}
