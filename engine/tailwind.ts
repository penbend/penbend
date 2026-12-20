import { layoutFields } from '../resources/ts/preview/layout.ts';

import type { StaticStyle } from '../resources/ts/preview/elementStyle.ts';
import type { EntrySource } from '../resources/ts/preview/nested.ts';
import type { Utility } from '../resources/ts/preview/utilities.ts';
import type { Root } from 'postcss';

type Family = { key: string; label: string; property: string; choices: string[]; breakpoint?: string }
const spacing = '0 px 0.5 1 1.5 2 2.5 3 3.5 4 5 6 7 8 9 10 11 12 14 16 20 24 28 32';
const prefix = (name: string, steps: string) => steps.split(' ').map((value) => name + '-' + value);

export function utilityFamilies(css: string, source: string): Family[] {
    const names = new Set(['black', 'white', 'transparent']);
    for (const match of css.matchAll(/--color-([a-zA-Z0-9_-]{1,60})\s*:/g)) {
        if (names.size >= 150) break;
        names.add(match[1]);
    }
    // Include each scale used in the component, including colors from the default theme.
    for (const match of source.matchAll(/\b(?:bg|text)-([a-z][\w-]{0,40})-(?:50|[1-9]00|950)\b/g)) {
        if (names.size >= 260) break;
        for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950])
            names.add(match[1] + '-' + shade);
    }
    const colors = [...names].join(' ');
    const families: Family[] = [];
    function add(key: string, label: string, property: string, choices: string[]) {
        families.push({ key: 'tw-' + key, label, property, choices });
    }
    for (const [suffix, axis, label] of [
        ['', '', 'Padding'],
        ['x', '-inline', 'Horizontal'],
        ['y', '-block', 'Vertical'],
        ['t', '-top', 'Top'],
        ['r', '-right', 'Right'],
        ['b', '-bottom', 'Bottom'],
        ['l', '-left', 'Left'],
    ]) {
        add('p' + suffix, label, 'padding' + axis, prefix('p' + suffix, spacing));
    }
    add('gap', 'Gap', 'gap', prefix('gap', spacing));
    add('width', 'Width', 'width', ['w-auto', 'w-full', 'w-fit', 'w-max', 'w-min']);
    add('height', 'Height', 'height', ['h-auto', 'h-full', 'h-fit', 'h-max', 'h-min']);
    for (const field of layoutFields)
        add(
            field.key,
            field.label,
            field.property,
            field.options.map(([, utility]) => utility),
        );
    add('rounded', 'Radius', 'border-radius', [
        'rounded',
        ...prefix('rounded', 'none xs sm md lg xl 2xl 3xl 4xl full'),
    ]);
    add(
        'size',
        'Font size',
        'font-size',
        prefix('text', 'xs sm base lg xl 2xl 3xl 4xl 5xl 6xl 7xl 8xl 9xl'),
    );
    add(
        'weight',
        'Weight',
        'font-weight',
        prefix('font', 'thin extralight light normal medium semibold bold extrabold black'),
    );
    add('color', 'Text color', 'color', prefix('text', colors));
    add('bg', 'Fill', 'background-color', prefix('bg', colors));
    // Support intentional breakpoint additions alongside existing responsive classes.
    const breakpoints = new Set(['sm', 'md', 'lg', 'xl', '2xl']);
    for (const match of css.matchAll(/--breakpoint-([a-z][a-z0-9-]{0,40})\s*:/g)) {
        if (breakpoints.size >= 32) break;
        breakpoints.add(match[1]);
    }
    const responsive = new Set(source.match(/\b[\w-]+:[\w.-]+/g) ?? []);
    for (const family of [...families]) {
        for (const breakpoint of breakpoints) {
            const choices = family.choices.map((name) => breakpoint + ':' + name);
            if (
                [
                    'tw-rounded',
                    'tw-weight',
                    'tw-size',
                    'tw-bg',
                    'tw-color',
                    'tw-px',
                    'tw-py',
                    'tw-pt',
                    'tw-pb',
                    'tw-pr',
                    'tw-pl',
                    'tw-display',
                    'tw-direction',
                    'tw-wrap',
                    'tw-items',
                    'tw-justify',
                    'tw-gap',
                    'tw-p',
                    'tw-columns',
                    'tw-width',
                    'tw-height',
                ].includes(family.key) ||
                choices.some((name) => responsive.has(name))
            )
                families.push({
                    ...family,
                    breakpoint,
                    key: 'tw-' + breakpoint + '-' + family.key.slice(3),
                    label: breakpoint + ' · ' + family.label,
                    choices,
                });
        }
    }
    return families;
}

// Avoid adding a second competing base class over an unsupported or arbitrary value.
const layoutPatterns: Record<string, RegExp> = {
    'tw-display':
        /^(?:block|inline|inline-block|(?:inline-)?(?:grid|flex|table)|table-.*|flow-root|contents|list-item|hidden)$/,
    'tw-direction': /^flex-(?:col|row)(?:-reverse)?$/,
    'tw-wrap': /^flex-(?:wrap|wrap-reverse|nowrap)$/,
    'tw-columns': /^grid-cols-/,
    'tw-justify': /^justify-(?!items-|self-)/,
    'tw-items': /^items-/,
    'tw-p': /^p[trblxyse]?-/,
    'tw-gap': /^gap-/,
    'tw-width': /^w-/,
    'tw-height': /^h-/,
};
// On a root with no existing choice, be conservative about custom utilities
// such as text-brand and bg-[...]. Never add a second conflicting declaration.
const appearancePatterns: Record<string, RegExp> = {
    'tw-rounded': /^rounded(?:-|$)/,
    'tw-bg': /^bg-/,
    'tw-weight': /^font-/,
    'tw-color': /^text-/,
    'tw-size': /^text-/,
};
export function classFields(
    value: string,
    style: StaticStyle | undefined,
    families: Family[],
    container = false,
    root = false,
) {
    const tokens = value.split(/\s+/);
    const allowNew = root || container || tokens.some((t) => /^(?:inline-)?(?:grid|flex)$/.test(t));
    const declarations = style?.value.split(';').map((d) => d.split(':')[0].trim().toLowerCase()) ?? [];
    const fields: Utility[] = [];
    for (const family of families) {
        const { property } = family;
        const shadowed = declarations.some(
            (name) =>
                name === property || property.startsWith(name + '-') || name.startsWith(property + '-'),
        );
        const matches = tokens.filter((token) => {
            if (family.choices.includes(token)) return true;
            const px = /^(p[trblxy]?|gap|rounded|text)-\[\d+(?:\.\d+)?px\]$/.exec(token);
            return (
                ! family.breakpoint && px && family.key === (px[1] === 'text' ? 'tw-size' : 'tw-' + px[1])
            );
        });
        const baseKey = family.breakpoint
            ? family.key.replace('tw-' + family.breakpoint + '-', 'tw-')
            : family.key;
        const pattern = layoutPatterns[baseKey] ??
            (root && ! matches.length ? appearancePatterns[baseKey] : undefined);
        if (matches.length > 1) continue;
        if (
            ! matches.length &&
            (family.breakpoint ? ! fields.some((f) => f.key === baseKey) : ! allowNew || ! pattern)
        )
            continue;
        if (family.breakpoint && ! matches.length && ! pattern) {
            const prefix = family.breakpoint + ':';
            const similar =
                baseKey === 'tw-bg'
                    ? 'bg-'
                    : baseKey === 'tw-rounded'
                      ? 'rounded'
                      : baseKey === 'tw-weight'
                        ? 'font-'
                        : baseKey.startsWith('tw-p')
                          ? baseKey.slice(3) + '-'
                          : 'text-';
            if (
                tokens.some(
                    (t) => t.startsWith(prefix + similar) || t.startsWith(prefix + '!' + similar),
                )
            )
                continue;
        }
        if (
            pattern &&
            tokens.some((token) => {
                if (token === matches[0]) return false;
                const scope = family.breakpoint ? family.breakpoint + ':' : '';
                if (! token.startsWith(scope)) return false;
                const part = token.slice(scope.length).replace(/^!|!$/g, '');
                // Existing axis overrides can coexist with a general padding class.
                if (matches.length && baseKey === 'tw-p' && /^p[trblxyse]-/.test(part)) return false;
                return pattern.test(part) || part.startsWith('[' + property + ':');
            })
        )
            continue;
        const current = matches[0] ?? '';
        fields.push({ ...family, current, shadowed });
    }
    return fields;
}

// Keep only literal utilities emitted by the project's compiler for this CSS property.
export function verifyUtilities(root: Root, entry: EntrySource, requested: Map<string, string>) {
    const generated = new Map<string, Set<string>>();
    const media = new Map<string, string>();
    root.walkRules((rule) => {
        if (! rule.selector.startsWith('.')) return;
        const token = rule.selector
            .slice(1)
            .replace(/\\32 /g, '2')
            .replace(/\\([.:[\]])/g, '$1');
        if (token.includes(':')) {
            const condition = rule.parent;
            const query =
                condition?.type === 'atrule' && condition.name === 'media' ? condition.params : '';
            media.set(token, media.has(token) && media.get(token) !== query ? '' : query);
        }
        const properties = generated.get(token) ?? new Set<string>();
        for (const node of rule.nodes) if (node.type === 'decl') properties.add(node.prop);
        generated.set(token, properties);
    });
    for (const [token, property] of requested) {
        if (! generated.get(token)?.has(property))
            throw Error('Tailwind did not generate the expected utility for ' + token + '.');
    }
    for (const site of entry.elements) {
        const list = site.element?.classes;
        if (! list) continue;
        list.fields = list.fields.filter((field) => {
            const available = (name: string) => generated.get(name)?.has(field.property);
            field.choices = field.choices.filter(available);
            if (field.breakpoint) {
                const query = media.get(field.current || field.choices[0]);
                if (query && field.choices.every((choice) => media.get(choice) === query))
                    field.media = query;
            }
            return (
                (! field.current || available(field.current)) &&
                field.choices.some((c) => c !== field.current)
            );
        });
    }
}
