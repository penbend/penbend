export function hexColor(input: string) {
    const hex = input.trim().replace(/^#/, '').toLowerCase();
    if (! /^([a-f0-9]{3}|[a-f0-9]{6})$/.test(hex)) return;
    return '#' + (hex.length === 3 ? [...hex].map((v) => v + v).join('') : hex);
}
export type HSV = { h: number; s: number; v: number }
export function toHSV(hex: string): HSV {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const v = Math.max(r, g, b),
        delta = v - Math.min(r, g, b);
    const hue = ! delta
        ? 0
        : v === r
          ? (g - b) / delta
          : v === g
            ? (b - r) / delta + 2
            : (r - g) / delta + 4;
    return { h: (360 + 60 * hue) % 360, s: v ? delta / v : 0, v };
}
export function toHex({ h, s, v }: HSV) {
    const channel = (n: number) => {
        const k = (n + h / 60) % 6;
        return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
            .toString(16)
            .padStart(2, '0');
    };
    return '#' + channel(5) + channel(3) + channel(1);
}
