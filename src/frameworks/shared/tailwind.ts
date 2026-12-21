import { layoutFields } from '../../core/layout.ts';

import type { StaticStyle } from '../../core/elementStyle.ts';
import type { PreviewState, Utility } from '../../core/utilities.ts';
import type { EntrySource } from './nested.ts';
import type { Root } from 'postcss';

interface Family {
    state?: PreviewState;
    key: string;
    label: string;
    property: string;
    choices: string[];
    breakpoint?: string;
}

const spacing = '0 px 0.5 1 1.5 2 2.5 3 3.5 4 5 6 7 8 9 10 11 12 14 16 20 24 28 32';

function prefix(name: string, steps: string): string[] {
    return steps.split(' ').map((value) => name + '-' + value);
}

export function utilityFamilies(css: string, source: string): Family[] {
    const names = new Set(['black', 'white', 'transparent']);

    for (const match of css.matchAll(/--color-([a-zA-Z0-9_-]{1,60})\s*:/g)) {
        if (names.size >= 150) {
            break;
        }

        names.add(match[1]);
    }

    // Include each scale used in the component, including colors from the default theme.
    for (const match of source.matchAll(/\b(?:bg|text)-([a-z][\w-]{0,40})-(?:50|[1-9]00|950)\b/g)) {
        if (names.size >= 260) {
            break;
        }

        for (const shade of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) {
            names.add(match[1] + '-' + shade);
        }
    }

    const colors = [...names].join(' ');
    const families: Family[] = [];

    function add(key: string, label: string, property: string, choices: string[]): void {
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
    const sizes = 'auto full fit max min ' + spacing + ' 36 40 44 48 52 56 60 64 72 80 96';
    add('width', 'Width', 'width', prefix('w', sizes));
    add('height', 'Height', 'height', prefix('h', sizes));

    for (const [axis, property] of [
        ['w', 'width'],
        ['h', 'height'],
    ]) {
        for (const bound of ['min', 'max']) {
            const name = bound + '-' + property;
            add(
                name,
                name,
                name,
                prefix(bound + '-' + axis, sizes + ' none screen xs sm md lg xl 2xl'),
            );
        }
    }

    add(
        'rows',
        'Rows',
        'grid-template-rows',
        prefix('grid-rows', '1 2 3 4 5 6 7 8 9 10 11 12 none'),
    );
    add('border-width', 'Border width', 'border-width', ['border', ...prefix('border', '0 2 4 8')]);
    add(
        'border-style',
        'Border style',
        'border-style',
        prefix('border', 'solid dashed dotted double hidden none'),
    );
    add('border-color', 'Border color', 'border-color', prefix('border', colors));
    add('overflow', 'Overflow', 'overflow', prefix('overflow', 'auto hidden clip visible scroll'));
    add('shadow', 'Shadow', 'box-shadow', [
        'shadow',
        ...prefix('shadow', '2xs xs sm md lg xl 2xl none'),
    ]);

    for (const match of source.matchAll(
        /\b(w|h)-\[\d{1,4}(?:\.\d{1,3})?(?:px|rem|em|%|vh|vw|ch)\]/g,
    )) {
        const field = families.find(
            (family) => family.key === (match[1] === 'w' ? 'tw-width' : 'tw-height'),
        );

        if (field && field.choices.length < 100 && ! field.choices.includes(match[0])) {
            field.choices.push(match[0]);
        }
    }

    for (const field of layoutFields) {
        add(
            field.key,
            field.label,
            field.property,
            field.options.map(([, utility]) => utility),
        );
    }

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
        if (breakpoints.size >= 32) {
            break;
        }

        breakpoints.add(match[1]);
    }

    const responsive = new Set(source.match(/\b[\w-]+:[\w.-]+/g) ?? []);

    for (const family of [...families]) {
        for (const breakpoint of breakpoints) {
            const choices = family.choices.map((name) => breakpoint + ':' + name);

            if (! /^tw-p[trbl]$/.test(family.key) || choices.some((name) => responsive.has(name))) {
                families.push({
                    ...family,
                    breakpoint,
                    key: 'tw-' + breakpoint + '-' + family.key.slice(3),
                    label: breakpoint + ' · ' + family.label,
                    choices,
                });
            }
        }
    }

    const variants = new Set(source.match(/(?:[\w-]+:)*(?:hover|focus|disabled):[\w.-]+/g) ?? []);

    // Generate state colors for the current project palette. Other families
    // are offered when the component already uses that variant.
    for (const family of [...families]) {
        for (const state of ['hover', 'focus', 'disabled'] as const) {
            const prefix = family.breakpoint ? family.breakpoint + ':' : '';
            const choices = family.choices.map(
                (name) => prefix + state + ':' + name.slice(prefix.length),
            );

            if (
                family.property !== 'background-color' &&
                ! choices.some((name) => variants.has(name))
            ) {
                continue;
            }

            families.push({
                ...family,
                state,
                choices,
                key: family.key.replace('tw-', 'tw-state-' + state + '-'),
                label: state + ' · ' + family.label,
            });
        }
    }

    // Resolve conflicts with project styles only for base size and spacing.
    // The project's compiler must emit the important declaration before it
    // can be offered as a choice or used in a reviewed patch.
    for (const family of families) {
        if (['tw-width', 'tw-height', 'tw-p', 'tw-gap'].includes(family.key)) {
            family.choices.push(...family.choices.map((name) => name + '!'));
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
    'tw-min-width': /^min-w-/,
    'tw-min-height': /^min-h-/,
    'tw-max-width': /^max-w-/,
    'tw-max-height': /^max-h-/,
    'tw-rows': /^grid-rows-/,
    'tw-overflow': /^overflow-/,
    'tw-shadow': /^shadow(?:-|$)/,
    'tw-border-width': /^border(?:$|-\d|-\[|-[trblxyse](?:-|$))/,
    'tw-border-color': /^border-(?!\d|solid$|dotted$|dashed$|double$|hidden$|none$)/,
    'tw-border-style': /^border-(?:solid|dashed|dotted|double|hidden|none)$/,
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
): Utility[] {
    const tokens = value.split(/\s+/);
    const allowNew =
        root || container || tokens.some((utility) => /^(?:inline-)?(?:grid|flex)$/.test(utility));
    const declarations =
        style?.value
            .split(';')
            .map((declaration) => declaration.split(':')[0].trim().toLowerCase()) ?? [];
    const fields: Utility[] = [];

    for (const family of families) {
        const { property } = family;
        const shadowed = declarations.some(
            (name) =>
                name === property ||
                property.startsWith(name + '-') ||
                name.startsWith(property + '-'),
        );
        const matches = tokens.filter((token) => {
            if (family.choices.includes(token)) {
                return true;
            }

            const px = /^(p[trblxy]?|gap|rounded|text)-\[\d+(?:\.\d+)?px\]$/.exec(token);

            return (
                ! family.state &&
                ! family.breakpoint &&
                px &&
                family.key === (px[1] === 'text' ? 'tw-size' : 'tw-' + px[1])
            );
        });
        const familyKey = family.state
            ? family.key.replace('tw-state-' + family.state + '-', 'tw-')
            : family.key;
        const baseKey = family.breakpoint
            ? familyKey.replace('tw-' + family.breakpoint + '-', 'tw-')
            : familyKey;
        const variant = [family.breakpoint, family.state].filter(Boolean).join(':');
        const scope = variant ? variant + ':' : '';
        // A single, editable p-* can keep supplying the other three edges.
        // Leave logical edges, axis overrides and important padding alone.
        const uniform =
            /^tw-p[trbl]$/.test(family.key) &&
            fields.find((field) => field.key === 'tw-p')?.current;
        const edgePattern = uniform && ! uniform.endsWith('!') ? /^p[trblxyse]-/ : undefined;
        const pattern =
            layoutPatterns[baseKey] ??
            edgePattern ??
            (root && ! matches.length ? appearancePatterns[baseKey] : undefined);

        if (matches.length > 1) {
            continue;
        }

        if (
            ! matches.length &&
            (variant ? ! fields.some((utility) => utility.key === baseKey) : ! allowNew || ! pattern)
        ) {
            continue;
        }

        if (variant && ! matches.length && ! pattern) {
            const prefix = scope;
            let similar;

            if (baseKey === 'tw-bg') {
                similar = 'bg-';
            } else if (baseKey === 'tw-rounded') {
                similar = 'rounded';
            } else if (baseKey === 'tw-weight') {
                similar = 'font-';
            } else if (baseKey.startsWith('tw-p')) {
                similar = baseKey.slice(3) + '-';
            } else {
                similar = 'text-';
            }

            if (
                tokens.some(
                    (utility) =>
                        utility.startsWith(prefix + similar) ||
                        utility.startsWith(prefix + '!' + similar),
                )
            ) {
                continue;
            }
        }

        if (
            pattern &&
            tokens.some((token) => {
                if (token === matches[0]) {
                    return false;
                }

                if (! token.startsWith(scope)) {
                    return false;
                }

                const part = token.slice(scope.length).replace(/^!|!$/g, '');

                // Existing axis overrides can coexist with a general padding class.
                if (matches.length && baseKey === 'tw-p' && /^p[trblxyse]-/.test(part)) {
                    return false;
                }

                return pattern.test(part) || part.startsWith('[' + property + ':');
            })
        ) {
            continue;
        }

        const current = matches[0] ?? '';
        fields.push({ ...family, current, shadowed });
    }

    return fields;
}

// Keep only literal utilities emitted by the project's compiler for this CSS property.
export function verifyUtilities(
    root: Root,
    entry: EntrySource,
    requested: Map<string, string>,
): void {
    const generated = new Map<string, Set<string>>();
    const media = new Map<string, string>();
    root.walkRules((rule) => {
        if (! rule.selector.startsWith('.')) {
            return;
        }

        const token = rule.selector
            .replace(/(?<!\\):(?:hover|focus|disabled)$/, '')
            .slice(1)
            .replace(/\\32 /g, '2')
            .replace(/\\([!.:[\]])/g, '$1');

        if (token.includes(':')) {
            const queries: string[] = [];
            let condition = rule.parent;

            while (condition?.type === 'atrule' || condition?.type === 'rule') {
                if (condition.type === 'atrule' && condition.name === 'media') {
                    const width = condition.params
                        .replace(/(?: and )?\(hover:\s*hover\)(?: and )?/g, '')
                        .trim();

                    if (width) {
                        queries.push(width);
                    }
                }

                condition = condition.parent;
            }

            const query = queries.join(' and ');
            media.set(token, media.has(token) && media.get(token) !== query ? '' : query);
        }

        const properties = generated.get(token) ?? new Set<string>();

        for (const node of rule.nodes) {
            if (node.type === 'decl' && (! token.endsWith('!') || node.important)) {
                properties.add(node.prop);
            }
        }

        generated.set(token, properties);
    });

    for (const [token, property] of requested) {
        if (! generated.get(token)?.has(property)) {
            throw new Error('Tailwind did not generate the expected utility for ' + token + '.');
        }
    }

    for (const site of entry.elements) {
        const list = site.element?.classes;

        if (! list) {
            continue;
        }

        list.fields = list.fields.filter((field) => {
            function available(name: string): boolean | undefined {
                return generated.get(name)?.has(field.property);
            }

            field.choices = field.choices.filter(available);

            if (field.breakpoint) {
                const query = media.get(field.current || field.choices[0]);

                if (query && field.choices.every((choice) => media.get(choice) === query)) {
                    field.media = query;
                }
            }

            return (
                (! field.current || available(field.current)) &&
                field.choices.some((choice) => choice !== field.current)
            );
        });
    }
}
