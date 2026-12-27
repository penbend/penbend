// The card on the first screen. A person changes it there, and sees what that does to the code.
export interface DemoCard {
    radius: number;
    // A multiple of 4, because each step of Tailwind is 4 pixels.
    padding: number;
    fill: Fill;
}

// The same card as in the example project. It is content, so nobody translates it.
export const content = {
    name: 'SessionCard',
    time: '10:00',
    title: 'Type in motion',
    host: 'Lou Martin',
    length: '45 min',
};

export const fills = {
    shell: { color: '#f7f6f1', text: '#1b302e' },
    moss: { color: '#d7ec99', text: '#1b302e' },
    peach: { color: '#ffc098', text: '#1b302e' },
    lagoon: { color: '#16534d', text: '#f7f6f1' },
};

export type Fill = keyof typeof fills;

export const original: DemoCard = { radius: 8, padding: 24, fill: 'shell' };
export const changed: DemoCard = { radius: 32, padding: 24, fill: 'moss' };

const radii: Record<number, string> = {
    0: 'none',
    4: 'sm',
    6: 'md',
    8: 'lg',
    12: 'xl',
    16: '2xl',
    24: '3xl',
    32: '4xl',
};

export function classesOf({ radius, padding, fill }: DemoCard): string[] {
    return ['rounded-' + (radii[radius] ?? `[${radius}px]`), 'bg-' + fill, 'p-' + padding / 4];
}
