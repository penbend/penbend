import { ArrowLeftRight, ArrowUpRight, Columns2, Component as ComponentIcon } from '@lucide/vue';
import { computed, type ComputedRef, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { keyFor, previews } from '../preview/session';

import type { ChildView } from '../../core/preview';
import type { Canvas } from '../canvas/useCanvas';
import type { DropdownItem } from '../controls';
import type { useComponentEditing } from '../useComponentEditing';

interface InspectorControls {
    child: ComputedRef<ChildView | undefined>;
    busy: Ref<boolean>;
    swap(): { available: readonly unknown[]; show(): void } | undefined;
    tools(): DropdownItem[];
}

export function useComponentActions(
    canvas: Canvas,
    editing: ReturnType<typeof useComponentEditing>,
    controls: InspectorControls,
): ComputedRef<DropdownItem[]> {
    const { t } = useI18n();
    const { layer, multiple, modal, focus } = canvas;
    const { child, busy } = controls;
    const { draftComponent, extracted, commands, opening } = editing;

    return computed(() => {
        const actions: DropdownItem[] = [];
        const source = layer.value?.source;

        if (! source || multiple.value) {
            return actions;
        }

        const swap = controls.swap();

        if (swap?.available.length) {
            actions.push({ label: t('swapComponent'), icon: ArrowLeftRight, action: swap.show });
        }

        if (
            child.value?.componentPath &&
            ! draftComponent.value &&
            ! focus.value &&
            ! extracted.value
        ) {
            actions.push({
                label: t('openFileLabel', { name: child.value.componentPath.split('/').at(-1) }),
                icon: ArrowUpRight,
                disabled: opening.value,
                action: editing.open,
            });
        }

        if (commands.canExtract()) {
            actions.push({
                label: t('createComponent'),
                icon: ComponentIcon,
                disabled: busy.value,
                action: commands.extract,
            });
        }

        if (commands.canExplore()) {
            actions.push({
                label: t('exploreVariants'),
                icon: ComponentIcon,
                disabled: busy.value,
                action: commands.explore,
            });
        }

        if (! layer.value?.parent && ! child.value && previews.has(keyFor(source))) {
            actions.push({
                label: t('compareDrafts'),
                icon: Columns2,
                disabled: busy.value,
                action: () => (modal.value = 'compare'),
            });
        }

        return [...actions, ...controls.tools()];
    });
}
