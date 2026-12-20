import { normalizedToken, type Theme, tokenKind } from '../../core/theme.ts';
import { hash } from './project.ts';
import { resolveColor, type Token } from './scan.ts';
import { readTheme, tokenUsage } from './theme.ts';

import type { Root } from 'postcss';

function rootTokens(compiled: Root): Token[] {
    const tokens: Token[] = [];
    compiled.walkRules((rule) => {
        if (! rule.selectors.includes(':root')) {
            return;
        }

        for (const declaration of rule.nodes) {
            if (declaration.type === 'decl' && /^--[a-zA-Z0-9_-]+$/.test(declaration.prop)) {
                tokens.push({
                    name: declaration.prop,
                    value: declaration.value,
                    path: '',
                    line: 0,
                });
            }
        }
    });

    return tokens;
}

function resolveColors(tokens: Token[]): Record<string, string> {
    const colors: Record<string, string> = {};
    const names = new Set<string>();

    for (const token of tokens) {
        if (names.has(token.name)) {
            delete colors[token.name];
            continue;
        }

        names.add(token.name);
        const hex = resolveColor(token, tokens);

        if (hex) {
            colors[token.name] = hex;
        }
    }

    return colors;
}

export function previewTheme(
    compiled: Root,
    references: Map<string, string>,
    css?: string,
    styleText?: string,
): { colors: Record<string, string>; theme?: Theme } {
    const tokens = rootTokens(compiled);
    const colors = resolveColors(tokens);
    let theme: Theme | undefined;

    if (css && styleText !== undefined) {
        try {
            const editable = readTheme(styleText, true);
            const design: NonNullable<Theme['design']> = {};
            const usage = tokenUsage(compiled, references);
            const seen = new Set<string>();

            for (const { name, value } of tokens) {
                const kind = tokenKind(name);

                if (! kind || colors[name] || value.length > 240) {
                    continue;
                }

                if (seen.has(name)) {
                    delete design[name];
                    continue;
                }

                seen.add(name);
                design[name] = { value, kind, usage: usage[name] ?? [] };
            }

            for (const [name, token] of Object.entries(editable)) {
                const found = colors[name] ?? design[name]?.value;

                if (! found || normalizedToken(token.value) !== normalizedToken(found)) {
                    delete editable[name];
                }
            }

            theme = { path: css, version: hash(styleText), tokens: editable, design, usage };
        } catch {
            /* Custom syntax can still preview without token writeback. */
        }
    }

    return { colors, theme };
}
