import { computed, type ComputedRef, onBeforeUnmount, type Ref, shallowRef } from 'vue';

import { textStyle, type TypeKey, typePatch } from '../../core/appearance';
import { editText, textTarget, type TextTarget } from '../../core/directText';
import { editInstance, templateId } from '../../core/instanceChanges';
import { type Box, type Instance, type Layer, node, type Page } from '../../core/model';
import { startInlineEdit } from '../preview/inlineEdit';
import { type ChildView, fields, keyFor, previewFor, slotInitial } from '../preview/session';

import type { Canvas } from '../canvas/useCanvas';

interface InlineSlot {
    layer: string;
    key: string;
    value: string;
}

interface ToolbarBounds extends Box {
    frameTop?: number;
}

interface InlineText {
    activeText: Ref<(() => void) | undefined>;
    sidebarPage: ComputedRef<Page>;
    inspectorLayer: ComputedRef<Layer | undefined>;
    quickText: ComputedRef<Partial<Record<TypeKey, string>> | undefined>;
    quickBounds: ComputedRef<ToolbarBounds | undefined>;
    formatText(key: TypeKey, value?: string, live?: boolean): void;
    doubleClick(event: MouseEvent): void;
}

function textLabel(
    target: TextTarget,
    source: Instance,
    child: ChildView,
    pageSlot: boolean,
): string {
    if (target.scope === 'item') {
        return 'Label · Preview only';
    }

    if (pageSlot) {
        return (target.key === '$text' ? 'Default' : target.key.slice(6)) + ' slot';
    }

    if (target.scope === 'literal') {
        return 'Text · ' + source.path.split('/').at(-1);
    }

    if (target.scope === 'instance') {
        return target.key + ' · Instance only';
    }

    return child.name + ' · ' + target.key;
}

export function useInlineText(
    canvas: Canvas,
    child: ComputedRef<ChildView | undefined>,
    activeScope: ComputedRef<string>,
    busy: Ref<boolean>,
    editDefinition: () => Promise<void>,
): InlineText {
    const {
        basePage,
        layer,
        previewStyle,
        toast,
        page,
        pan,
        drawing,
        pick,
        selected,
        childId,
        focus,
        textEdit,
        box,
        tx,
        ty,
        scale,
        stage,
        patch,
    } = canvas;
    const inlineSlot = shallowRef<InlineSlot>();
    const activeText = shallowRef<() => void>();

    function startTextEdit(
        element: Element,
        source: Instance,
        target: TextTarget,
        label: string,
    ): void {
        const frame = element
            .closest('[data-layer]')
            ?.querySelector<HTMLIFrameElement>(':scope > iframe');
        const owner = layer.value;

        if (! frame?.contentWindow || ! owner) {
            return;
        }

        activeText.value?.();
        // Remember natural sizing before the first keystroke changes the measured label.
        const id = owner.id;
        const fitted = { ...owner };

        if (target.scope === 'slot') {
            canvas.fitSlot(fitted);
        }

        const sizing = { widthMode: fitted.widthMode, heightMode: fitted.heightMode };

        if (target.scope === 'slot') {
            previewStyle(sizing);
        }

        function finish(value?: string): void {
            activeText.value = undefined;
            inlineSlot.value = undefined;

            if (target.scope === 'slot') {
                previewStyle();
            }

            if (! value || node(basePage.value, id)?.source !== source) {
                return;
            }

            try {
                const next = editText(source, target, value);

                if (next !== source) {
                    canvas.commitText(id, next, target.scope === 'slot' ? sizing : {});
                }
            } catch (error) {
                toast((error as Error).message);
            }
        }

        function update(value: string): void {
            if (target.scope === 'slot') {
                inlineSlot.value = { layer: id, key: target.key, value };
            }
        }

        update(target.value);
        activeText.value = startInlineEdit(frame, target, label, finish, update);
        canvas.point();
    }

    onBeforeUnmount(() => activeText.value?.());

    function editSlot(slot: HTMLElement, key: string): void {
        const hit = canvas.targetAt(slot, 'deep');

        if (! hit) {
            return;
        }

        const instance = node(page.value, hit.layer)?.source;
        const entry = instance && previewFor(instance)?.entry;
        const filled = page.value.nodes.some(
            (candidate) => candidate.parent === hit.layer && candidate.slotName === key,
        );
        const initial = slotInitial(entry, key, filled);

        if (initial === undefined || hit.layer.startsWith('definition-')) {
            return;
        }

        pick(hit.layer);
        const source = layer.value?.source;

        if (! source) {
            return;
        }

        const target: TextTarget = {
            scope: 'slot',
            id: hit.layer,
            key,
            initial,
            value: source.slots?.[key] ?? initial,
            x: slot.offsetLeft,
            y: slot.offsetTop,
            w: slot.offsetWidth,
            h: slot.offsetHeight,
            size: Number(slot.dataset.fontSize),
            weight: Number(slot.dataset.fontWeight),
        };
        startTextEdit(slot, source, target, (key === 'default' ? 'Default' : key) + ' slot');
    }

    function doubleClick(event: MouseEvent): void {
        if (pan.value || drawing.value || busy.value || event.button !== 0) {
            return;
        }

        const element = document.elementFromPoint(event.clientX, event.clientY);
        const handle = element?.closest<HTMLElement>('.corner')?.dataset.corner;

        if (handle) {
            return canvas.hug(handle);
        }

        if (element?.closest('.template-grip,.board-name')) {
            return;
        }

        const slot = element?.closest<HTMLElement>('[data-slot-name]');

        if (slot && slot.dataset.slotName) {
            editSlot(slot, slot.dataset.slotName);

            return;
        }

        const pageSlot = element?.closest<HTMLElement>('[data-page-slot]');
        const hit = canvas.targetAt(
            element,
            pageSlot || event.metaKey || event.ctrlKey ? 'deep' : 'deeper',
        );

        if (! hit) {
            return;
        }

        const { layer: id, child: site } = hit;

        if (pageSlot) {
            pick(id, site);
        } else if (id !== selected.value || site !== childId.value) {
            return pick(id, site);
        }

        if (! site) {
            return textEdit(id);
        }

        const index = element?.closest<HTMLElement>('[data-text-index]')?.dataset.textIndex;
        const source = layer.value?.source;

        if (
            index === undefined &&
            child.value?.componentPath &&
            (! focus.value || focus.value.saved)
        ) {
            return void editDefinition();
        }

        if (index === undefined || ! source || ! child.value) {
            return;
        }

        const target = textTarget(
            child.value,
            child.value.texts[Number(index)],
            fields.get(keyFor(source)) ?? [],
        );

        if (! target) {
            return;
        }

        if (element) {
            startTextEdit(
                element,
                source,
                target,
                textLabel(target, source, child.value, !! pageSlot),
            );
        }
    }

    // Keep the sidebar in sync without sending props back into the live DOM and losing the caret.
    const sidebarPage = computed(() => {
        const draft = inlineSlot.value;

        if (! draft) {
            return page.value;
        }

        return {
            ...page.value,
            nodes: page.value.nodes.map((candidate) => {
                if (candidate.id !== draft.layer || ! candidate.source) {
                    return candidate;
                }

                return {
                    ...candidate,
                    source: {
                        ...candidate.source,
                        slots: { ...candidate.source.slots, [draft.key]: draft.value },
                    },
                };
            }),
        };
    });

    const inspectorLayer = computed(() =>
        node(inlineSlot.value ? sidebarPage.value : canvas.documentPage.value, selected.value),
    );

    const quickText = computed(() => {
        const current = inspectorLayer.value;

        if (current?.kind === 'text') {
            return textStyle(current);
        }

        const element = child.value?.element;

        if (current?.source && element && (element.label || child.value?.texts.length)) {
            return element.style;
        }

        return undefined;
    });

    const quickBounds = computed(() => {
        const bounds = box.value;
        const view = child.value;

        if (! bounds || ! quickText.value) {
            return;
        }

        const x = tx.value + (bounds.x + (view?.x ?? 0)) * scale.value;
        const y = ty.value + (bounds.y + (view?.y ?? 0)) * scale.value;
        const width = (view?.w ?? bounds.w) * scale.value;
        const height = (view?.h ?? bounds.h) * scale.value;

        if (
            x + width < 0 ||
            y + height < 0 ||
            x > (stage.value?.clientWidth ?? 0) ||
            y > (stage.value?.clientHeight ?? 0)
        ) {
            return;
        }

        const root = node(page.value, canvas.currentPath.value[0]?.layer ?? null);
        const frameTop = root?.kind === 'frame' ? ty.value + root.y * scale.value : undefined;

        return { x, y, w: width, h: height, frameTop };
    });

    function formatText(key: TypeKey, value?: string, live = false): void {
        const current = inspectorLayer.value;

        if (! current || ! value) {
            return previewStyle();
        }

        const weight = child.value?.element?.utilities?.find(
            (field) =>
                (field.breakpoint ?? '') === activeScope.value && field.property === 'font-weight',
        );
        const css = current.source?.nested?.[templateId(childId.value)];
        const utility =
            (activeScope.value ? activeScope.value + ':' : '') +
            (value === '700' ? 'font-bold' : 'font-normal');
        const useClass =
            key === 'font-weight' &&
            weight &&
            ! weight.shadowed &&
            css?.[key] === undefined &&
            weight.choices.includes(utility);
        const changes = current.source
            ? {
                  source: editInstance(
                      current.source,
                      childId.value,
                      useClass
                          ? { [weight.key]: utility === weight.current ? undefined : utility }
                          : { [key]: value },
                  ),
              }
            : typePatch(key, value);

        if (live) {
            previewStyle(changes);
        } else {
            previewStyle();
            patch(changes);
        }
    }

    return {
        activeText,
        sidebarPage,
        inspectorLayer,
        quickText,
        quickBounds,
        formatText,
        doubleClick,
    };
}
