import { fromChannels, shownColor, toChannels } from './color.ts';

// The CSS values with more than one part, as the fields of the inspector show them. A value that
// the fields cannot show gives undefined, so the inspector leaves it as it is.
export interface Shadow {
    inset: boolean;
    x: number;
    y: number;
    blur: number;
    spread: number;
    color: string;
}

export const filters = {
    blur: { unit: 'px', initial: 4, max: 999 },
    brightness: { unit: '%', initial: 120, max: 1000 },
    contrast: { unit: '%', initial: 120, max: 1000 },
    saturate: { unit: '%', initial: 120, max: 1000 },
    grayscale: { unit: '%', initial: 100, max: 100 },
    sepia: { unit: '%', initial: 100, max: 100 },
    invert: { unit: '%', initial: 100, max: 100 },
    'hue-rotate': { unit: 'deg', initial: 90, max: 360 },
} as const;

export type FilterName = keyof typeof filters;

export interface Filter {
    name: FilterName;
    amount: number;
}

export const gradients = ['linear', 'radial', 'conic'] as const;

export interface GradientStop {
    color: string;
    at: number;
    // The place of the middle color between this stop and the next one.
    middle?: number;
}

export interface Gradient {
    kind: (typeof gradients)[number];
    angle: number;
    // The shape, the center and the color space, as in the code.
    details?: string;
    stops: GradientStop[];
}

const directions = [
    'top',
    'right top',
    'right',
    'bottom right',
    'bottom',
    'bottom left',
    'left',
    'left top',
];

function round(value: number): number {
    return Number(value.toFixed(2));
}

// Split a value at each separator that is not inside a function.
export function splitValue(value: string, separator: ',' | ' '): string[] {
    const parts = [''];
    let depth = 0;

    for (const character of value) {
        if (character === separator && ! depth) {
            parts.push('');
            continue;
        }

        depth += Number(character === '(') - Number(character === ')');
        parts[parts.length - 1] += character;
    }

    return parts.map((part) => part.trim()).filter(Boolean);
}

function readShadow(value: string): Shadow | undefined {
    const parts = splitValue(value, ' ');
    const inset = parts.includes('inset');
    const lengths = parts.filter((part) => /^(?:-?[\d.]+px|0)$/.test(part));
    const colors = parts.filter((part) => part !== 'inset' && ! lengths.includes(part));
    const color = colors.length === 1 ? shownColor(colors[0]) : undefined;

    if (! color || lengths.length < 2 || lengths.length > 4) {
        return;
    }

    const [x, y, blur = 0, spread = 0] = lengths.map((length) => round(parseFloat(length)));

    return { inset, x, y, blur, spread, color };
}

export function readShadows(value: string): Shadow[] | undefined {
    if (value === 'none') {
        return [];
    }

    const shadows = splitValue(value, ',').map(readShadow);

    if (! shadows.every((shadow) => shadow !== undefined)) {
        return;
    }

    // Tailwind adds shadows without a color or a size.
    return shadows.filter(
        ({ color, x, y, blur, spread }) => color !== '#00000000' || x || y || blur || spread,
    );
}

export function writeShadows(shadows: Shadow[]): string {
    return (
        shadows
            .map(({ inset, x, y, blur, spread, color }) =>
                [
                    ...(inset ? ['inset'] : []),
                    ...[x, y, blur, spread].map((length) => length + 'px'),
                    color,
                ].join(' '),
            )
            .join(', ') || 'none'
    );
}

function readFilter(value: string): Filter | undefined {
    const [, name, text, unit = ''] = /^([a-z-]+)\((-?[\d.]+)(px|%|deg)?\)$/.exec(value) ?? [];

    if (! Object.hasOwn(filters, name ?? '')) {
        return;
    }

    const definition = filters[name as FilterName];
    const amount = Number(text) * (definition.unit === '%' && ! unit ? 100 : 1);

    if (! Number.isFinite(amount) || (unit && unit !== definition.unit)) {
        return;
    }

    return { name: name as FilterName, amount: round(amount) };
}

export function readFilters(value: string): Filter[] | undefined {
    if (value === 'none') {
        return [];
    }

    const list = splitValue(value, ' ').map(readFilter);

    return list.every((filter) => filter !== undefined) ? list : undefined;
}

export function writeFilters(list: Filter[]): string {
    return (
        list.map(({ name, amount }) => name + '(' + amount + filters[name].unit + ')').join(' ') ||
        'none'
    );
}

// Read the part before the first color, for example "to right in oklab" or "from 90deg at center".
function readDirection(kind: Gradient['kind'], value: string): Omit<Gradient, 'stops'> | undefined {
    const text = value.replace(/^from /, '');
    const angle = /^(-?[\d.]+)deg/.exec(text);
    const side = /^to ((?:top|bottom|left|right)(?: (?:top|bottom|left|right))?)/.exec(text);
    const rest = text.slice((angle ?? side)?.[0].length ?? 0).trim();
    const sides = side?.[1].split(' ').sort().join(' ');

    if (
        rest &&
        ! /^(?:(?:circle|ellipse)?\s*(?:(?:closest|farthest)-(?:side|corner))?\s*(?:at [a-z\d\s.%-]+?)?)?\s*(?:in [a-z\d-]+(?: \w+ hue)?)?$/.test(
            rest,
        )
    ) {
        return;
    }

    return {
        kind,
        angle: sides ? directions.indexOf(sides) * 45 : Number(angle?.[1] ?? initialAngle(kind)),
        ...(rest ? { details: rest } : {}),
    };
}

function initialAngle(kind: Gradient['kind']): number {
    return kind === 'linear' ? 180 : 0;
}

export function readGradient(value: string): Gradient | undefined {
    const [, kind, body] = /^(linear|radial|conic)-gradient\((.+)\)$/.exec(value) ?? [];

    if (! gradients.some((name) => name === kind)) {
        return;
    }

    const name = kind as Gradient['kind'];
    const parts = splitValue(body, ',');
    const direction = shownColor(splitValue(parts[0], ' ')[0]) ? undefined : parts.shift();
    const settings = direction
        ? readDirection(name, direction)
        : { kind: name, angle: initialAngle(name) };
    const stops: (Omit<GradientStop, 'at'> & { at?: number })[] = [];

    for (const part of parts) {
        const [color, place, ...others] = splitValue(part, ' ');
        const shown = shownColor(color);
        const at = /^-?[\d.]+%$/.test(place ?? color)
            ? round(parseFloat(place ?? color))
            : undefined;

        if (! shown && ! place && at !== undefined && stops.length) {
            stops.at(-1)!.middle = at;
        } else if (shown && ! others.length && (! place || at !== undefined)) {
            stops.push({ color: shown, ...(place ? { at } : {}) });
        } else {
            return;
        }
    }

    if (! settings || stops.length < 2) {
        return;
    }

    return { ...settings, stops: placeStops(stops) };
}

// CSS puts the stops without a place at equal distances between their neighbors.
function placeStops(stops: (Omit<GradientStop, 'at'> & { at?: number })[]): GradientStop[] {
    const last = stops.length - 1;
    const places = stops.map(({ at }, index) => at ?? { 0: 0, [last]: 100 }[index]);

    return stops.map((stop, index) => {
        const before = places.findLastIndex((at, place) => at !== undefined && place <= index);
        const after = places.findIndex((at, place) => at !== undefined && place >= index);
        const start = places[before]!;
        const part = after === before ? 0 : (index - before) / (after - before);

        return { ...stop, at: round(start + (places[after]! - start) * part) };
    });
}

export function colorAt(
    stops: GradientStop[],
    at: number,
    resolve: (color: string) => string,
): string {
    const ordered = [...stops].sort((first, second) => first.at - second.at);
    const after = ordered.find((stop) => stop.at >= at) ?? ordered.at(-1)!;
    const before = ordered.findLast((stop) => stop.at <= at) ?? ordered[0];
    const part = after.at === before.at ? 0 : (at - before.at) / (after.at - before.at);
    const [start, end] = [before, after].map((stop) => toChannels(resolve(stop.color)));

    return fromChannels([
        start[0] + (end[0] - start[0]) * part,
        start[1] + (end[1] - start[1]) * part,
        start[2] + (end[2] - start[2]) * part,
        start[3] + (end[3] - start[3]) * part,
    ]);
}

export function writeGradient({ kind, angle, details, stops }: Gradient): string {
    const directed = kind === 'conic' ? 'from ' + angle + 'deg' : angle + 'deg';
    const settings = [kind === 'radial' ? '' : directed, details].filter(Boolean).join(' ');
    const colors = [...stops]
        .sort((first, second) => first.at - second.at)
        .flatMap(({ color, at, middle }) => [
            color + ' ' + at + '%',
            ...(middle === undefined ? [] : [middle + '%']),
        ]);

    return kind + '-gradient(' + [...(settings ? [settings] : []), ...colors].join(', ') + ')';
}
