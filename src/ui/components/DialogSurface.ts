import { h } from 'vue';

import type { DialogHTMLAttributes, FunctionalComponent, VNode } from 'vue';

type Props = DialogHTMLAttributes & {
    modal?: boolean;
    surface?: 'paper' | 'chrome';
};

function show({ el: element }: VNode): void {
    if (element instanceof HTMLDialogElement && ! element.open) {
        element.showModal();
    }
}

// Functional roots keep refs native, including for dialogs opened on demand.
export const DialogSurface: FunctionalComponent<Props> = (
    { modal, surface, ...attributes },
    { slots },
) =>
    h(
        'dialog',
        {
            'data-ui': 'dialog',
            'data-surface': surface,
            onVnodeMounted: modal !== undefined && modal !== false ? show : undefined,
            ...attributes,
        },
        slots.default?.(),
    );

DialogSurface.inheritAttrs = false;
