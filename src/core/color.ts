// The red, green, blue and alpha parts of a color, each from 0 to 1.
export type Channels = [red: number, green: number, blue: number, alpha: number];

export type Triple = [number, number, number];

function clamp(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function toByte(value: number): string {
    return Math.round(clamp(value) * 255)
        .toString(16)
        .padStart(2, '0');
}

// Read a hex color with or without its #, in its short or long form.
export function hexColor(input: string): string | undefined {
    const hex = input.trim().replace(/^#/, '').toLowerCase();

    if (! /^(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(hex)) {
        return;
    }

    const long = hex.length < 6 ? [...hex].map((value) => value + value).join('') : hex;

    return '#' + long.replace(/^(.{6})ff$/, '$1');
}

export function toChannels(hex: string): Channels {
    const [red, green, blue, alpha] = [1, 3, 5, 7].map(
        (index) => parseInt(hex.slice(index, index + 2) || 'ff', 16) / 255,
    );

    return [red, green, blue, alpha];
}

export function fromChannels([red, green, blue, alpha]: Channels): string {
    const suffix = toByte(alpha);

    return '#' + [red, green, blue].map(toByte).join('') + (suffix === 'ff' ? '' : suffix);
}

function toLinear(value: number): number {
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value: number): number {
    return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}

function multiply(matrix: Triple[], values: Triple): Triple {
    return matrix.map((row) =>
        row.reduce((sum, factor, index) => sum + factor * values[index], 0),
    ) as Triple;
}

// Björn Ottosson's Oklab matrices, for linear sRGB.
function fromOklab(lab: Triple): Triple {
    const cones = multiply(
        [
            [1, 0.3963377774, 0.2158037573],
            [1, -0.1055613458, -0.0638541728],
            [1, -0.0894841775, -1.291485548],
        ],
        lab,
    ).map((value) => value ** 3) as Triple;

    return multiply(
        [
            [4.0767416621, -3.3077115913, 0.2309699292],
            [-1.2684380046, 2.6097574011, -0.3413193965],
            [-0.0041960863, -0.7034186147, 1.707614701],
        ],
        cones,
    ).map((value) => fromLinear(Math.max(0, value))) as Triple;
}

function toOklab(rgb: Triple): Triple {
    const cones = multiply(
        [
            [0.4122214708, 0.5363325363, 0.0514459929],
            [0.2119034982, 0.6806995451, 0.1073969566],
            [0.0883024619, 0.2817188376, 0.6299787005],
        ],
        rgb.map(toLinear) as Triple,
    ).map(Math.cbrt) as Triple;

    return multiply(
        [
            [0.2104542553, 0.793617785, -0.0040720468],
            [1.9779984951, -2.428592205, 0.4505937099],
            [0.0259040371, 0.7827717662, -0.808675766],
        ],
        cones,
    );
}

export function fromOklch([lightness, chroma, hue]: Triple): Triple {
    const angle = (hue * Math.PI) / 180;

    return fromOklab([lightness, chroma * Math.cos(angle), chroma * Math.sin(angle)]);
}

export function toOklch(rgb: Triple): Triple {
    const [lightness, a, b] = toOklab(rgb);
    const chroma = Math.hypot(a, b);

    // A gray has no hue.
    return [
        lightness,
        chroma < 0.0005 ? 0 : chroma,
        chroma < 0.0005 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
    ];
}

// Hue in degrees, saturation and value from 0 to 1.
export function toHsv([red, green, blue]: Triple): Triple {
    const value = Math.max(red, green, blue);
    const delta = value - Math.min(red, green, blue);
    let hue;

    if (! delta) {
        hue = 0;
    } else if (value === red) {
        hue = (green - blue) / delta;
    } else if (value === green) {
        hue = (blue - red) / delta + 2;
    } else {
        hue = (red - green) / delta + 4;
    }

    return [(360 + 60 * hue) % 360, value ? delta / value : 0, value];
}

export function fromHsv([hue, saturation, value]: Triple): Triple {
    return [5, 3, 1].map((offset) => {
        const sector = (offset + hue / 60) % 6;

        return value * (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1)));
    }) as Triple;
}

export function toHsl(rgb: Triple): Triple {
    const [hue, saturation, value] = toHsv(rgb);
    const lightness = value * (1 - saturation / 2);
    const room = Math.min(lightness, 1 - lightness);

    return [hue, room ? (value - lightness) / room : 0, lightness];
}

export function fromHsl([hue, saturation, lightness]: Triple): Triple {
    const value = lightness + saturation * Math.min(lightness, 1 - lightness);

    return fromHsv([hue, value ? 2 * (1 - lightness / value) : 0, value]);
}

function amount(text: string, whole: number): number {
    if (text === 'none') {
        return 0;
    }

    return text.endsWith('%') ? (parseFloat(text) / 100) * whole : parseFloat(text);
}

// Browsers report a color in the form of its source, so the fields need one form for all.
export function cssColor(value: string): string | undefined {
    if (value.startsWith('#')) {
        return hexColor(value);
    }

    if (value === 'transparent') {
        return '#00000000';
    }

    const call = /^(rgba?|oklch|oklab|color)\(([\w\s.,%/+-]+)\)$/.exec(value);

    if (! call) {
        return;
    }

    const [, name] = call;
    const parts = call[2].split(/[\s,/]+/);

    if (name === 'color' && parts.shift() !== 'srgb') {
        return;
    }

    const [first, second, third, opacity = '1'] = parts;
    const alpha = clamp(amount(opacity, 1));
    let rgb: Triple;

    if (name.startsWith('rgb')) {
        rgb = [first, second, third].map((part) => amount(part, 255) / 255) as Triple;
    } else if (name === 'color') {
        rgb = [first, second, third].map((part) => amount(part, 1)) as Triple;
    } else if (name === 'oklch') {
        rgb = fromOklch([amount(first, 1), amount(second, 0.4), amount(third, 360)]);
    } else {
        rgb = fromOklab([amount(first, 1), amount(second, 0.4), amount(third, 0.4)]);
    }

    return rgb.some(Number.isNaN) ? undefined : fromChannels([...rgb, alpha]);
}

const link = /^var\(--[\w-]{1,120}\)$/;

// A color that a field can show: a token of the project, or a fixed color.
export function shownColor(value: string): string | undefined {
    return link.test(value) ? value : cssColor(value);
}
