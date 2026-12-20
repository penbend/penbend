import postcss, { type Declaration, type Root } from 'postcss';

import { type ColorToken, normalizedToken, type Theme, tokenLiteral } from '../../core/theme.ts';

function globalToken(declaration: Declaration): boolean {
    let parent = declaration.parent;

    if (
        (parent?.type === 'rule' && parent.selector === ':root') ||
        (parent?.type === 'atrule' &&
            parent.name === 'theme' &&
            /^(?:static)?$/.test(parent.params))
    ) {
        parent = parent.parent;

        while (parent?.type === 'atrule' && parent.name === 'layer') {
            parent = parent.parent;
        }

        return parent?.type === 'root';
    }

    return false;
}

function locations(source: string, design = false): Map<string, ColorToken & { start: number }> {
    const seen = new Set<string>();
    const found = new Map<string, ColorToken & { start: number }>();
    postcss.parse(source).walkDecls(/^--[\w-]+$/, (declaration) => {
        const name = declaration.prop;

        if (seen.has(name)) {
            found.delete(name);

            return;
        }

        seen.add(name);
        const value = declaration.value.trim();

        if (
            ! globalToken(declaration) ||
            declaration.important ||
            (! /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) && ! (design && tokenLiteral(name, value)))
        ) {
            return;
        }

        const { start, end } = declaration.source!;

        if (! start || ! end) {
            return;
        }

        const offset = start.offset + Number(source.startsWith('\ufeff'));
        const prefix = name + (declaration.raws.between ?? ':');

        if (! source.startsWith(prefix + value, offset)) {
            return;
        }

        found.set(name, {
            start: offset + prefix.length,
            line: start.line,
            value,
            prefix,
            suffix: source.slice(
                offset + prefix.length + value.length,
                offset + end.offset - start.offset,
            ),
        });
    });

    return found;
}

export function readTheme(source: string, design = false): Theme['tokens'] {
    return Object.fromEntries(
        [...locations(source, design)].map(([name, { line, value, prefix, suffix }]) => [
            name,
            { line, value, prefix, suffix },
        ]),
    );
}

export function patchTheme(source: string, edits: Record<string, string>): string {
    const tokens = locations(source, true);
    const changes = Object.entries(edits).map(([name, value]) => {
        const token = tokens.get(name);

        if (
            ! token ||
            typeof value !== 'string' ||
            ! (token.value.startsWith('#')
                ? /^#[\da-f]{6}$/i.test(value)
                : tokenLiteral(name, value))
        ) {
            throw new Error('Unsupported CSS color edit.');
        }

        if (normalizedToken(token.value) === normalizedToken(value)) {
            throw new Error('Color is unchanged.');
        }

        return { start: token.start, end: token.start + token.value.length, value };
    });

    if (! changes.length) {
        throw new Error('Select at least one CSS color.');
    }

    for (const { start, end, value } of changes.sort(
        (first, second) => second.start - first.start,
    )) {
        source = source.slice(0, start) + value + source.slice(end);
    }

    return source;
}

// Cross-reference the CSS the project actually compiled with classes in the
// loaded Vue files. Never attribute all of Tailwind's safelisted classes to a page.
export function tokenUsage(root: Root, files: Map<string, string>): { [k: string]: string[] } {
    const classes = new Map<string, Set<string>>();
    const hits = new Map<string, Set<string>>();

    function add(name: string, location: string): void {
        const sites = hits.get(name) ?? new Set<string>();

        if (sites.size < 80) {
            sites.add(location);
        }

        hits.set(name, sites);
    }

    function refs(value: string): string[] {
        return [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);
    }

    root.walkRules((rule) => {
        if (! /^\.[\w\\:.%-]+$/.test(rule.selector)) {
            return;
        }

        const name = rule.selector.slice(1).replaceAll('\\', '');
        const keys = classes.get(name) ?? new Set<string>();

        for (const node of rule.nodes) {
            if (node.type === 'decl') {
                for (const ref of refs(node.value)) {
                    keys.add(ref);
                }
            }
        }

        if (keys.size) {
            classes.set(name, keys);
        }
    });

    for (const [path, source] of files) {
        const lines = source.split('\n');

        for (const [currentIndex, line] of lines.entries()) {
            for (const key of refs(line)) {
                add(key, path + ':' + (currentIndex + 1));
            }
        }

        if (! /\.(vue|[jt]sx)$/.test(path)) {
            continue;
        }

        for (const match of source.matchAll(/\sclass(?:Name)?\s*=\s*(["'])([^"']*)\1/g)) {
            const line = source.slice(0, match.index + 1).split('\n').length;

            for (const token of match[2].split(/\s+/)) {
                for (const key of classes.get(token) ?? []) {
                    add(key, path + ':' + line + ' · ' + token);
                }
            }
        }
    }

    return Object.fromEntries([...hits].map(([key, locations]) => [key, [...locations].sort()]));
}
