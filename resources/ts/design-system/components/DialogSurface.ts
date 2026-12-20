import { h } from 'vue';

import type { DialogHTMLAttributes, FunctionalComponent, VNode } from 'vue';

type Props = DialogHTMLAttributes & {
    modal?: boolean
    surface?: 'paper' | 'chrome'
}

function show({ el }: VNode) {
    if (el instanceof HTMLDialogElement && ! el.open) el.showModal();
}

// Functional roots keep refs native, including for dialogs opened on demand.
export const DialogSurface: FunctionalComponent<Props> = ({ modal, surface, ...attrs }, { slots }) =>
    h('dialog', {
        'data-ui': 'dialog',
        'data-surface': surface,
        onVnodeMounted: modal !== undefined && modal !== false ? show : undefined,
        ...attrs,
    }, slots.default?.());

DialogSurface.inheritAttrs = false;
