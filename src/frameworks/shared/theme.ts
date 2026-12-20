import postcss, { type Declaration } from 'postcss';

import {
    type ColorToken,
    normalizedToken,
    type Theme,
    tokenLiteral,
} from '../../core/theme.ts';

function globalToken(d: Declaration) {
    let parent = d.parent;
    if (
        (parent?.type === 'rule' && parent.selector === ':root') ||
        (parent?.type === 'atrule' && parent.name === 'theme' && /^(?:static)?$/.test(parent.params))
    ) {
        parent = parent.parent;
        while (parent?.type === 'atrule' && parent.name === 'layer') parent = parent.parent;
        return parent?.type === 'root';
    }
    return false;
}

function locations(source: string, design = false) {
    const seen = new Set<string>();
    const found = new Map<string, ColorToken & { start: number }>();
    postcss.parse(source).walkDecls(/^--[\w-]+$/, (d) => {
        const name = d.prop;
        if (seen.has(name)) {
            found.delete(name);
            return;
        }
        seen.add(name);
        const value = d.value.trim();
        if (
            ! globalToken(d) ||
            d.important ||
            (! /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) && ! (design && tokenLiteral(name, value)))
        )
            return;
        const { start, end } = d.source!;
        if (! start || ! end) return;
        const offset = start.offset + Number(source.startsWith('\ufeff'));
        const prefix = name + (d.raws.between ?? ':');
        if (! source.startsWith(prefix + value, offset)) return;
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
        [...locations(source, design)].map(([name, { line, value, prefix, suffix }]) => [name, { line, value, prefix, suffix }]),
    );
}

export function patchTheme(source: string, edits: Record<string, string>) {
    const tokens = locations(source, true);
    const changes = Object.entries(edits).map(([name, value]) => {
        const token = tokens.get(name);
        if (
            ! token ||
            typeof value !== 'string' ||
            ! (token.value.startsWith('#') ? /^#[\da-f]{6}$/i.test(value) : tokenLiteral(name, value))
        )
            throw Error('Unsupported CSS color edit.');
        if (normalizedToken(token.value) === normalizedToken(value)) throw Error('Color is unchanged.');
        return { start: token.start, end: token.start + token.value.length, value };
    });
    if (! changes.length) throw Error('Select at least one CSS color.');
    for (const { start, end, value } of changes.sort((a, b) => b.start - a.start))
        source = source.slice(0, start) + value + source.slice(end);
    return source;
}

// Cross-reference the CSS the project actually compiled with classes in the
// loaded Vue files. Never attribute all of Tailwind's safelisted classes to a page.
export function tokenUsage(root: import('postcss').Root, files: Map<string, string>) {
    const classes = new Map<string, Set<string>>();
    const hits = new Map<string, Set<string>>();
    function add(name: string, location: string) {
        const sites = hits.get(name) ?? new Set<string>();
        if (sites.size < 80) sites.add(location);
        hits.set(name, sites);
    }
    const refs = (value: string) => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
    root.walkRules((rule) => {
        if (! /^\.[\w\\:.%-]+$/.test(rule.selector)) return;
        const name = rule.selector.slice(1).replaceAll('\\', '');
        const keys = classes.get(name) ?? new Set<string>();
        for (const node of rule.nodes)
            if (node.type === 'decl') for (const ref of refs(node.value)) keys.add(ref);
        if (keys.size) classes.set(name, keys);
    });
    for (const [path, source] of files) {
        const lines = source.split('\n');
        for (const [i, line] of lines.entries())
            for (const key of refs(line)) add(key, path + ':' + (i + 1));
        if (! /\.(vue|[jt]sx)$/.test(path)) continue;
        for (const match of source.matchAll(/\sclass(?:Name)?\s*=\s*(["'])([^"']*)\1/g)) {
            const line = source.slice(0, match.index + 1).split('\n').length;
            for (const token of match[2].split(/\s+/))
                for (const key of classes.get(token) ?? []) add(key, path + ':' + line + ' · ' + token);
        }
    }
    return Object.fromEntries([...hits].map(([key, locations]) => [key, [...locations].sort()]));
}
