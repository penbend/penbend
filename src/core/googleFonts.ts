import catalogue from './googleFonts.json' with { type: 'json' };

const families: Record<string, string[]> = catalogue;
export const googleFonts = Object.keys(families);

export function isGoogleFont(name: string): boolean {
    return Object.hasOwn(families, name);
}

export function googleUrl(name: string, weight: number, italic: boolean): string | undefined {
    if (! isGoogleFont(name)) {
        return;
    }

    const styles = families[name];
    const matching = styles.filter((style) => style.endsWith('i') === italic);
    const available = matching.length ? matching : styles;
    const closest = available.reduce((best, style) => {
        const distance = Math.abs(parseInt(style) - weight);

        return distance < Math.abs(parseInt(best) - weight) ? style : best;
    });
    const variant = closest.endsWith('i') ? 'ital,wght@1,' + parseInt(closest) : 'wght@' + closest;

    return (
        'https://fonts.googleapis.com/css2?family=' +
        name.replaceAll(' ', '+') +
        ':' +
        variant +
        '&display=swap'
    );
}

export function googleImport(name: string): string {
    if (! isGoogleFont(name)) {
        throw new Error('Unknown Google font.');
    }

    const styles = families[name];
    const variants = styles.map((style) => {
        const italic = style.endsWith('i') ? 1 : 0;

        return { italic, weight: parseInt(style) };
    });
    variants.sort((a, b) => a.italic - b.italic || a.weight - b.weight);
    const axes = variants.map(({ italic, weight }) => italic + ',' + weight).join(';');

    return (
        '@import url("https://fonts.googleapis.com/css2?family=' +
        name.replaceAll(' ', '+') +
        ':ital,wght@' +
        axes +
        '&display=swap");'
    );
}
