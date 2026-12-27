import { covers, overlaps } from '../../core/cssProperties.ts';
import { blendModes } from '../../core/elementStyle.ts';
import { layoutFields } from '../../core/layout.ts';
import { resolvedValue } from './compiledClasses.ts';

import type { StaticStyle } from '../../core/elementStyle.ts';
import type { ElementClasses, PreviewState, Utility } from '../../core/utilities.ts';
import type { CompiledClass, CompiledClasses } from './compiledClasses.ts';
import type { EntrySource } from './nested.ts';

// Which elements can receive a first class of this family. Without an offer, a
// family only changes or extends a class that the element already has.
type Offer = 'container' | 'root';

interface Family {
    state?: PreviewState;
    key: string;
    // The family without a breakpoint or state.
    base: string;
    label: string;
    property: string;
    choices: string[];
    breakpoint?: string;
    offer?: Offer;
}

interface CompiledFamily extends Family {
    condition: string;
    media?: string;
    firstOrder: number;
}

// Tailwind 4 changed the order of the words.
const corners =
    'top-left left-top top-right right-top bottom-left left-bottom bottom-right right-bottom';
const spacingSteps = '0 px 0.5 1 1.5 2 2.5 3 3.5 4 5 6 7 8 9 10 11 12 14 16 20 24 28 32';

function prefix(name: string, steps: string): string[] {
    return steps.split(' ').map((value) => name + '-' + value);
}

// The names that the project adds to a scale of Tailwind, such as card in --radius-card.
function ownSteps(css: string, scale: string): string {
    const names = Array.from(
        css.matchAll(new RegExp('--' + scale + '-([a-zA-Z][\\w-]{0,60})\\s*:', 'g')),
        ([, name]) => name,
    ).filter((name) => ! name.includes('--'));

    return [...new Set(names)]
        .slice(0, 40)
        .map((name) => ' ' + name)
        .join('');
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
    const spacing = spacingSteps + ownSteps(css, 'spacing');
    const families: Family[] = [];

    function add(
        key: string,
        label: string,
        property: string,
        choices: string[],
        offer?: Offer,
    ): void {
        families.push({ key: 'tw-' + key, base: 'tw-' + key, label, property, choices, offer });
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
        add(
            'p' + suffix,
            label,
            'padding' + axis,
            prefix('p' + suffix, spacing),
            suffix ? undefined : 'container',
        );
    }

    const negative = spacing.split(' ').filter((step) => step !== '0');

    for (const [suffix, axis, label] of [
        ['', '', 'Margin'],
        ['x', '-inline', 'Horizontal margin'],
        ['y', '-block', 'Vertical margin'],
        ['t', '-top', 'Top margin'],
        ['r', '-right', 'Right margin'],
        ['b', '-bottom', 'Bottom margin'],
        ['l', '-left', 'Left margin'],
    ]) {
        const name = 'm' + suffix;
        add(
            name,
            label,
            'margin' + axis,
            [
                ...prefix(name, 'auto ' + spacing),
                ...negative.map((step) => '-' + name + '-' + step),
            ],
            suffix ? undefined : 'container',
        );
    }

    add('gap', 'Gap', 'gap', prefix('gap', spacing), 'container');
    add('gap-x', 'Column gap', 'column-gap', prefix('gap-x', spacing));
    add('gap-y', 'Row gap', 'row-gap', prefix('gap-y', spacing));
    const sizes = 'auto full fit max min ' + spacing + ' 36 40 44 48 52 56 60 64 72 80 96';
    add('width', 'Width', 'width', prefix('w', sizes), 'container');
    add('height', 'Height', 'height', prefix('h', sizes), 'container');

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
                prefix(
                    bound + '-' + axis,
                    sizes + ' none screen xs sm md lg xl 2xl' + ownSteps(css, 'container'),
                ),
                'container',
            );
        }
    }

    add(
        'rows',
        'Rows',
        'grid-template-rows',
        prefix('grid-rows', '1 2 3 4 5 6 7 8 9 10 11 12 none'),
        'container',
    );
    add(
        'border-width',
        'Border width',
        'border-width',
        ['border', ...prefix('border', '0 2 4 8')],
        'container',
    );
    add(
        'border-style',
        'Border style',
        'border-style',
        prefix('border', 'solid dashed dotted double hidden none'),
        'container',
    );
    add('border-color', 'Border color', 'border-color', prefix('border', colors), 'container');
    add(
        'overflow',
        'Overflow',
        'overflow',
        prefix('overflow', 'auto hidden clip visible scroll'),
        'container',
    );
    add(
        'shadow',
        'Shadow',
        'box-shadow',
        ['shadow', ...prefix('shadow', '2xs xs sm md lg xl 2xl none' + ownSteps(css, 'shadow'))],
        'container',
    );

    for (const field of layoutFields) {
        add(
            field.key,
            field.label,
            field.property,
            field.options.map(([, utility]) => utility),
            'container',
        );
    }

    add(
        'rounded',
        'Radius',
        'border-radius',
        [
            'rounded',
            ...prefix('rounded', 'none xs sm md lg xl 2xl 3xl 4xl full' + ownSteps(css, 'radius')),
        ],
        'container',
    );
    add(
        'size',
        'Font size',
        'font-size',
        prefix('text', 'xs sm base lg xl 2xl 3xl 4xl 5xl 6xl 7xl 8xl 9xl' + ownSteps(css, 'text')),
        'root',
    );
    add(
        'weight',
        'Weight',
        'font-weight',
        prefix(
            'font',
            'thin extralight light normal medium semibold bold extrabold black' +
                ownSteps(css, 'font-weight'),
        ),
        'root',
    );
    const fonts = new Set(['sans', 'serif', 'mono']);

    for (const match of css.matchAll(/--font-(?!weight-)([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\s*:/g)) {
        if (fonts.size >= 40) {
            break;
        }

        fonts.add(match[1]);
    }

    add('font', 'Font', 'font-family', prefix('font', [...fonts].join(' ')));
    add(
        'leading',
        'Line height',
        'line-height',
        prefix(
            'leading',
            'none tight snug normal relaxed loose 3 4 5 6 7 8 9 10 11 12 14 16 20' +
                ownSteps(css, 'leading'),
        ),
    );
    add(
        'tracking',
        'Letter spacing',
        'letter-spacing',
        prefix('tracking', 'tighter tight normal wide wider widest' + ownSteps(css, 'tracking')),
    );
    add('align', 'Text align', 'text-align', prefix('text', 'left center right justify start end'));
    add('italic', 'Italic', 'font-style', ['italic', 'not-italic']);
    add('decoration', 'Decoration', 'text-decoration-line', [
        'underline',
        'line-through',
        'overline',
        'no-underline',
    ]);
    add(
        'opacity',
        'Opacity',
        'opacity',
        Array.from({ length: 101 }, (_, percent) => 'opacity-' + percent),
    );
    add('fit', 'Fit', 'object-fit', prefix('object', 'cover contain fill none scale-down'));
    add(
        'position',
        'Position',
        'object-position',
        prefix('object', 'center top right bottom left ' + corners),
    );
    add('aspect', 'Ratio', 'aspect-ratio', prefix('aspect', 'auto square video'));
    add('blend', 'Blend', 'mix-blend-mode', prefix('mix-blend', blendModes.join(' ')));
    add('color', 'Text color', 'color', prefix('text', colors), 'root');
    add('bg', 'Fill', 'background-color', prefix('bg', colors), 'root');
    // Support intentional breakpoint additions alongside existing responsive classes.
    const breakpoints = new Set(['sm', 'md', 'lg', 'xl', '2xl']);

    for (const match of css.matchAll(/--breakpoint-([a-z][a-z0-9-]{0,40})\s*:/g)) {
        if (breakpoints.size >= 32) {
            break;
        }

        breakpoints.add(match[1]);
    }

    const used = new Set(source.match(/[\w:.%[\]-]+/g) ?? []);
    // Compile breakpoints for the other families only when the component already
    // uses them. Offering every step on every component would slow down each preview.

    for (const family of [...families]) {
        const present = family.choices.some((name) => used.has(name));

        for (const breakpoint of breakpoints) {
            const choices = family.choices.map((name) => breakpoint + ':' + name);

            if (family.offer || present || choices.some((name) => used.has(name))) {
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

function setsProperty(entry: CompiledClass, property: string): boolean {
    return [...entry.declarations.keys()].some((name) => overlaps(name, property));
}

// A class outside the menu, such as leading-[1.1], can be replaced when no other
// style would disappear with it. For example, size-5 also sets the other axis.
function replaceable(
    entry: CompiledClass,
    { choices, property }: Pick<Family, 'choices' | 'property'>,
    { classes }: CompiledClasses,
): boolean {
    if (choices.includes(entry.name)) {
        return true;
    }

    const own = entry.declarations.get(property);
    const sample = classes.get(choices[0])!.declarations;

    return (
        !! own &&
        ! own.important &&
        [...entry.declarations].every(
            ([name, { value }]) =>
                name === property || name.startsWith('--') || sample.get(name)?.value === value,
        )
    );
}

// Keep the choices that the project's Tailwind really generates for the property,
// and offer the custom values that the component already uses.
export function compiledFamilies(
    families: Family[],
    compiled: CompiledClasses,
    source: string,
): CompiledFamily[] {
    const { classes } = compiled;
    const used = [...new Set(source.split(/[\s"'`]+/))].flatMap((name) => classes.get(name) ?? []);

    return families.flatMap((family) => {
        const choices = family.choices.filter((name) => {
            const declaration = classes.get(name)?.declarations.get(family.property);

            return declaration && declaration.important === name.endsWith('!');
        });

        if (! choices.length) {
            return [];
        }

        const { condition } = classes.get(choices[0])!;
        const custom = used.filter(
            (entry) =>
                entry.condition === condition &&
                ! choices.includes(entry.name) &&
                replaceable(entry, { ...family, choices }, compiled),
        );
        choices.push(...custom.slice(0, 40).map((entry) => entry.name));

        const generated = choices.map((name) => classes.get(name)!);
        const [{ media }] = generated;
        const firstOrder = Math.min(...generated.map((entry) => entry.order));
        const sameMedia = generated.every((entry) => entry.media === media);

        return [
            {
                ...family,
                choices,
                condition,
                firstOrder,
                ...(family.breakpoint && media && sameMedia ? { media } : {}),
            },
        ];
    });
}

// Tailwind's order decides between two classes. A new choice wins from an earlier
// class that sets the whole property, but not from one that sets a single side.
function winsFrom(order: number, other: CompiledClass, property: string): boolean {
    return [...other.declarations].every(
        ([name, { important }]) =>
            ! overlaps(name, property) ||
            (! important && covers(name, property) && other.order < order),
    );
}

export function classFields(
    value: string,
    style: StaticStyle | undefined,
    families: CompiledFamily[],
    compiled: CompiledClasses,
    container = false,
    root = false,
): ElementClasses {
    const used = [...new Set(value.split(/\s+/))].flatMap(
        (name) => compiled.classes.get(name) ?? [],
    );
    const permanent = used.filter((entry) => ! entry.condition);
    const layout = permanent.some((entry) =>
        /^(?:inline-)?(?:grid|flex)$/.test(entry.declarations.get('display')?.value ?? ''),
    );
    const inline =
        style?.value
            .split(';')
            .map((declaration) => declaration.split(':')[0].trim().toLowerCase())
            .filter(Boolean) ?? [];
    const fields: Utility[] = [];

    for (const family of families) {
        const { base, condition, firstOrder, offer, ...choice } = family;
        const { property } = family;
        const related = used.filter(
            (entry) => entry.condition === condition && setsProperty(entry, property),
        );
        const owners = related.filter((entry) => replaceable(entry, family, compiled));

        if (owners.length > 1) {
            continue;
        }

        const [owner] = owners;
        const others = related.filter((entry) => entry !== owner);

        if (owner) {
            const overruled = others.some((entry) =>
                [...entry.declarations].some(
                    ([name, { important }]) =>
                        covers(name, property) && (important || entry.order > owner.order),
                ),
            );

            if (overruled) {
                continue;
            }
        } else {
            const extendsClass = condition
                ? fields.some((field) => field.key === base)
                : others.length > 0 ||
                  (offer === 'container' && (container || root || layout)) ||
                  (offer === 'root' && root);

            if (! extendsClass || ! others.every((entry) => winsFrom(firstOrder, entry, property))) {
                continue;
            }
        }

        // An important class would also suppress breakpoints, states and single sides.
        const suppresses = used.some(
            (entry) =>
                entry !== owner &&
                setsProperty(entry, property) &&
                (entry.condition !== condition || ! winsFrom(Infinity, entry, property)),
        );
        const choices =
            suppresses && ! owner?.name.endsWith('!')
                ? family.choices.filter((name) => ! name.endsWith('!'))
                : family.choices;

        fields.push({
            ...choice,
            choices,
            current: owner?.name ?? '',
            shadowed: inline.some((name) => overlaps(name, property)),
        });
    }

    const classStyles = permanent.flatMap((entry) =>
        [...entry.declarations.keys()].filter((name) => ! name.startsWith('--')),
    );

    return {
        fields,
        classStyles: [...new Set(classStyles)],
        names: used.map((entry) => entry.name),
    };
}

// Store each value once per preview, even when hundreds of elements offer it.
export function classValues(
    families: CompiledFamily[],
    { classes, variables }: CompiledClasses,
): Pick<EntrySource, 'compiled' | 'tokens'> {
    const compiled: Record<string, string> = {};
    const tokens: Record<string, string> = {};

    for (const family of families) {
        if (family.condition) {
            continue;
        }

        for (const name of family.choices) {
            const { declarations } = classes.get(name)!;
            const { value } = declarations.get(family.property)!;
            // Tailwind composes shadows from variables, so "none" never appears in its CSS.
            const empty = declarations.get('--tw-shadow')?.value === '0 0 #0000';
            const resolved = empty ? 'none' : resolvedValue(value, variables);

            if (/^var\(--[\w-]+\)$/.test(value)) {
                tokens[name] = value;
            }

            if (resolved) {
                compiled[name] = resolved;
            }
        }
    }

    return { compiled, tokens };
}

// Stop before a write when the project's Tailwind does not generate a chosen class.
export function verifyUtilities(
    { classes }: CompiledClasses,
    requested: Map<string, string>,
): void {
    for (const [token, property] of requested) {
        if (! classes.get(token)?.declarations.has(property)) {
            throw new Error('Tailwind did not generate the expected utility for ' + token + '.');
        }
    }
}
