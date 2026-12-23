import { effectKeys, hiddenKey, imageKeys, isHiddenKey, validStyle } from './elementStyle.ts';

import type { Layer, Quad } from './model.ts';

// The inspector shows a canvas layer and an element of a page with the same CSS properties. Some of
// them have a field of their own in the layer. The others are in its styles.
type Changes = Record<string, string | undefined>;

// A style with its initial value adds nothing to the code.
const initial: Record<string, string> = {
    'background-color': 'transparent',
    'background-image': 'none',
    'border-style': 'solid',
    'box-shadow': 'none',
    filter: 'none',
    'mix-blend-mode': 'normal',
    'object-fit': 'cover',
    'object-position': 'center',
    'outline-width': '0px',
    scale: 'none',
};

// The CSS that a layer keeps in its styles.
const layerKeys = ['background-color', 'border-width', 'border-style', ...effectKeys, ...imageKeys];

export function validLayerStyles(styles: Layer['styles'] = {}): boolean {
    return Object.entries(styles).every(([name, value]) => {
        const key = layerKeys.find((key) => name === key || name === hiddenKey(key));

        return key !== undefined && validStyle(key, value);
    });
}

// The fill of a text is its color. The fill of an image is behind it, so it is a style.
function fillKey(layer: Layer): string | undefined {
    if (layer.kind === 'text') {
        return 'color';
    }

    return layer.kind === 'image' ? undefined : 'background-color';
}

function readSides(value: string): Quad {
    const [top, right = top, bottom = top, left = right] = value.split(' ').map(parseFloat);

    return [top, right, bottom, left];
}

export function borderWidths(layer: Layer): Quad {
    return readSides(layer.styles?.['border-width'] ?? layer.stroke + 'px');
}

export function visibleStyles(layer: Layer): Record<string, string> {
    return Object.fromEntries(
        Object.entries(layer.styles ?? {}).filter(([key]) => ! isHiddenKey(key)),
    );
}

export function layerStyle(layer: Layer): Record<string, string> {
    const fill = fillKey(layer);
    const corners = layer.corners ?? [layer.radius];

    return {
        opacity: String(layer.opacity / 100),
        visibility: layer.hidden ? 'hidden' : 'visible',
        'border-width': layer.stroke + 'px',
        'border-style': 'solid',
        'border-color': layer.border,
        'border-radius': corners.map((corner) => corner + 'px').join(' '),
        ...(fill ? { [fill]: layer.fill } : {}),
        ...(layer.kind === 'image' ? { 'object-fit': 'cover' } : {}),
        ...layer.styles,
    };
}

export function layerPatch(layer: Layer, changes: Changes): Partial<Layer> {
    const patch: Partial<Layer> = {};
    const styles: Changes = { ...layer.styles };

    for (const [key, value] of Object.entries(changes)) {
        if (key === fillKey(layer)) {
            patch.fill = value ?? 'transparent';
        } else if (key === 'opacity') {
            patch.opacity = Math.round(Number(value ?? 1) * 100);
        } else if (key === 'visibility') {
            patch.hidden = value === 'hidden';
        } else if (key === 'border-color') {
            patch.border = value ?? 'transparent';
        } else if (key === 'border-radius') {
            const corners = readSides(value ?? '0');
            const same = corners.every((corner) => corner === corners[0]);
            Object.assign(patch, same ? { radius: corners[0], corners: null } : { corners });
        } else if (key === 'border-width') {
            const sides = readSides(value ?? '0');
            const same = sides.every((side) => side === sides[0]);
            patch.stroke = Math.max(...sides);
            styles[key] = same ? undefined : value;
        } else {
            styles[key] = value === initial[key] ? undefined : value;
        }
    }

    const kept = Object.entries(styles).filter(([, value]) => value !== undefined);

    if (kept.length || layer.styles) {
        patch.styles = kept.length ? (Object.fromEntries(kept) as Layer['styles']) : undefined;
    }

    return patch;
}
