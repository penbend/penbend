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

export function reviewFrame(layer: Layer, element?: HTMLElement | null): ReviewFrameData {
    const source = layer.source!;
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

    return {
        values: source.values,
        slots: source.slots,
        address: source.address,
        width: element?.clientWidth || Math.ceil(layer.w),
        height: element?.clientHeight || Math.ceil(layer.h),
        fillWidth: layer.widthMode === 'fill',
        fillHeight: layer.heightMode === 'fill',
        autoHeight: ! layer.heightMode || layer.heightMode === 'hug',
        background,
    };
}

export type ReviewFrame = ReturnType<typeof reviewFrame>;
