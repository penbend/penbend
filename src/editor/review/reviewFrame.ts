import type { Layer } from '../../core/model';

// Canvas inputs are presentation data. Only the compiled proposal supplies
// template edits and theme changes to the review.
export function reviewFrame(layer: Layer, el?: HTMLElement | null) {
    const source = layer.source!;
    let background = 'var(--worktop, transparent)';
    for (let parent = el?.parentElement; parent?.hasAttribute('data-layer'); parent = parent.parentElement) {
        const color = getComputedStyle(parent).backgroundColor;
        if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
            background = color;
            break;
        }
    }
    return {
        values: source.values,
        slots: source.slots,
        width: el?.clientWidth || Math.ceil(layer.w),
        height: el?.clientHeight || Math.ceil(layer.h),
        fillWidth: layer.widthMode === 'fill',
        fillHeight: layer.heightMode === 'fill',
        autoHeight: ! layer.heightMode || layer.heightMode === 'hug',
        background,
    };
}
export type ReviewFrame = ReturnType<typeof reviewFrame>
