export function hexColor(input: string): string | undefined {
    const hex = input.trim().replace(/^#/, '').toLowerCase();

    if (! /^([a-f0-9]{3}|[a-f0-9]{6})$/.test(hex)) {
        return;
    }

    return '#' + (hex.length === 3 ? [...hex].map((value) => value + value).join('') : hex);
}

export interface HSV {
    h: number;
    s: number;
    v: number;
}

export function toHSV(hex: string): HSV {
    const [red, green, blue] = [1, 3, 5].map(
        (index) => parseInt(hex.slice(index, index + 2), 16) / 255,
    );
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

    return { h: (360 + 60 * hue) % 360, s: value ? delta / value : 0, v: value };
}

export function toHex({ h: hue, s: saturation, v: value }: HSV): string {
    function channel(offset: number): string {
        const sector = (offset + hue / 60) % 6;

        return Math.round(
            255 * value * (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1))),
        )
            .toString(16)
            .padStart(2, '0');
    }

    return '#' + channel(5) + channel(3) + channel(1);
}
