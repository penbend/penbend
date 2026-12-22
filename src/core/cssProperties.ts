const sides = ['top', 'right', 'bottom', 'left'];
const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const known = new Map<string, string[]>();

function expand(property: string): string[] {
    if (property === 'gap') {
        return ['row-gap', 'column-gap'];
    }

    if (property === 'overflow') {
        return ['overflow-x', 'overflow-y'];
    }

    // The preview supports horizontal writing, where the inline size is the width.
    if (/^(?:min-|max-)?(?:inline|block)-size$/.test(property)) {
        return [property.replace('inline-size', 'width').replace('block-size', 'height')];
    }

    const radius = /^border-(?:(.+)-)?radius$/.exec(property);

    if (radius) {
        // Logical corners depend on the writing direction, so they count as every corner.
        const named = corners.filter((corner) => corner === radius[1]);

        return (named.length ? named : corners).map((corner) => 'border-' + corner + '-radius');
    }

    const box =
        /^(padding|margin|border)(?:-(top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-(width|style|color))?$/.exec(
            property,
        );

    if (! box) {
        return [property];
    }

    const [, kind, side, part] = box;
    let edges = sides;

    if (side === 'inline') {
        edges = ['left', 'right'];
    } else if (side === 'block') {
        edges = ['top', 'bottom'];
    } else if (side) {
        edges = [side];
    }

    if (kind !== 'border') {
        return edges.map((edge) => kind + '-' + edge);
    }

    const parts = part ? [part] : ['width', 'style', 'color'];

    return edges.flatMap((edge) => parts.map((name) => 'border-' + edge + '-' + name));
}

// List the physical declarations behind a property, so a shorthand can be compared with a side.
export function longhands(property: string): string[] {
    let names = known.get(property);

    if (! names) {
        names = expand(property);
        known.set(property, names);
    }

    return names;
}

export function overlaps(first: string, second: string): boolean {
    const names = longhands(second);

    return first === second || longhands(first).some((name) => names.includes(name));
}

export function covers(outer: string, inner: string): boolean {
    const names = longhands(outer);

    return outer === inner || longhands(inner).every((name) => names.includes(name));
}
