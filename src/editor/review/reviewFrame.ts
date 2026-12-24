import type { Layer, PropValue } from '../../core/model';

// Canvas inputs are presentation data. Only the compiled proposal supplies
// template edits and theme changes to the review.
export interface ReviewFrameData {
    values: Record<string, PropValue>;
    slots: Record<string, string> | undefined;
    address: string | undefined;
    width: number;
    height: number;
    fillWidth: boolean;
    fillHeight: boolean;
    autoHeight: boolean;
    background: string;
}

// The color behind a layer on the canvas.
function backgroundOf(layer: Layer, element?: HTMLElement | null): string {
    let background = 'var(--worktop, transparent)';

    const frame = element?.querySelector(':scope > iframe');

    if (! layer.parent && frame) {
        const color = getComputedStyle(frame).backgroundColor;

        if (color !== 'rgba(0, 0, 0, 0)') {
            background = color;
        }
    }

    for (
        let parent = element?.parentElement;
        parent?.hasAttribute('data-layer');
        parent = parent.parentElement
    ) {
        const color = getComputedStyle(parent).backgroundColor;

        if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
            background = color;
            break;
        }
    }

    return background;
}

// A shared component has no place of its own, so it shows on the background of a layer that uses it.
export function reviewFrame(
    layer: Layer,
    element?: HTMLElement | null,
    user?: { layer: Layer; element?: HTMLElement | null },
): ReviewFrameData {
    const source = layer.source!;

    return {
        values: source.values,
        slots: source.slots,
        address: source.address ?? user?.layer.source?.address,
        width: element?.clientWidth || Math.ceil(layer.w),
        height: element?.clientHeight || Math.ceil(layer.h),
        fillWidth: layer.widthMode === 'fill',
        fillHeight: layer.heightMode === 'fill',
        autoHeight: ! layer.heightMode || layer.heightMode === 'hug',
        background: backgroundOf(user?.layer ?? layer, user ? user.element : element),
    };
}

export type ReviewFrame = ReturnType<typeof reviewFrame>;
