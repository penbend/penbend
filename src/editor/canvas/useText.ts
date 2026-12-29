import { computed, type ComputedRef, nextTick, onBeforeUnmount, type Ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';

import { editText, textName, textTarget, type TextTarget } from '../../core/directText';
import { type Instance, type Layer, node, type Page } from '../../core/model';
import { targets } from '../../frameworks/shared/nested';
import { editable } from '../componentFocus';
import { startInlineEdit } from '../preview/inlineEdit';
import {
    type ChildView,
    childViews,
    fields,
    fieldsKey,
    layerName,
    previewFor,
    slotInitial,
} from '../preview/session';

import type { SelectionTarget } from '../../core/layerSelection';
import type { Canvas } from './useCanvas';

interface InlineSlot {
    layer: string;
    key: string;
    value: string;
}

interface InlineText {
    activeText: Ref<(() => void) | undefined>;
    sidebarPage: ComputedRef<Page>;
    inspectorLayer: ComputedRef<Layer | undefined>;
    doubleClick(event: MouseEvent): void;
    editRow(target: SelectionTarget, key: string): Promise<void>;
}

function textLabel(
    target: TextTarget,
    source: Instance,
    child: ChildView,
    unsaved: string,
): string {
    const name = textName(target, !! child.element);

    if (target.scope === 'item') {
        return name + ' · ' + unsaved;
    }

    if (target.scope === 'instance') {
        return name + ' · Instance only';
    }

    return (
        (child.element ? name : layerName(child) + ' · ' + name) +
        ' · ' +
        source.path.split('/').at(-1)
    );
}

// Explain a design-only text once for each component.
const explained = new Set<string>();

export function useText(
    canvas: Canvas,
    child: ComputedRef<ChildView | undefined>,
    busy: Ref<boolean>,
    editComponent: () => Promise<void>,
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
    } = canvas;
    const { t } = useI18n();
    const inlineSlot = shallowRef<InlineSlot>();
    const activeText = shallowRef<() => void>();

    function explain(source: Instance, { reason }: TextTarget): void {
        if (reason) {
            explained.add(source.path);
            toast(t('textReason.' + reason));
        }
    }

    function startTextEdit(
        element: Element,
        source: Instance,
        target: TextTarget,
        label: string,
    ): void {
        const frame = element
            .closest('[data-layer]:has(> iframe)')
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
                const entry = previewFor(source)?.entry;
                const next = editText(source, target, value, entry && targets(entry));

                if (next === source) {
                    return;
                }

                canvas.commitText(id, next, target.scope === 'slot' ? sizing : {});

                if (! explained.has(source.path)) {
                    explain(source, target);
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
            field: key,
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

    // The component under the pointer, if it has a file to open.
    function componentAt(element: Element | null): SelectionTarget | undefined {
        const hit = canvas.targetAt(element, 'deep');
        const source = hit && node(page.value, hit.layer)?.source;
        const view = hit && childViews.get(hit.layer)?.find(({ id }) => id === hit.child);

        return editable(source, view?.componentPath, focus.value) ? hit : undefined;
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
        const open = componentAt(element);

        // A double-click opens the component under the pointer, as a double-click in the list does.
        if (open && ! pageSlot) {
            pick(open.layer, open.child);
        }

        const hit = canvas.targetAt(
            element,
            pageSlot || open || event.metaKey || event.ctrlKey ? 'deep' : 'deeper',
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

        // The space beside a text belongs to it when the layer has no other text.
        const view = child.value;
        const [only, second] = view?.element ? view.texts.filter((item) => ! item.hidden) : [];
        const text =
            element?.closest<HTMLElement>('[data-text-index]') ??
            (only && ! second ? textElement(hit, only.key) : undefined);

        const target = text && targetOf(text);
        const opens = editable(layer.value?.source, view?.componentPath, focus.value);

        // The text of a component can come from the place that uses it. Its layers are inside.
        if (text && target && ! (opens && isReadOnly(target))) {
            return editHit(text);
        }

        if (opens) {
            void editComponent();
        } else if (view?.element?.fixedText) {
            toast(t('textFixed'));
        }
    }

    function textElement(target: SelectionTarget, key: string): HTMLElement | undefined {
        const index = child.value?.texts.findIndex((hit) => hit.key === key);

        return (
            document.querySelector<HTMLElement>(
                `[data-layer="${target.layer}"] [data-child="${CSS.escape(target.child)}"] [data-text-index="${index}"]`,
            ) ?? undefined
        );
    }

    function targetOf(element: HTMLElement): TextTarget | undefined {
        const source = layer.value?.source;
        const view = child.value;
        const hit = view?.texts[Number(element.dataset.textIndex)];
        const own = focus.value?.saved
            ? undefined
            : ((source && fields.get(fieldsKey(source))) ?? []);

        return source && view && textTarget(view, hit, own);
    }

    // A shared component has no design of its own that can keep a text without a place in the code.
    function isReadOnly(target: TextTarget | undefined): boolean {
        return target?.scope === 'item' && !! focus.value;
    }

    function editHit(element: HTMLElement): void {
        const source = layer.value?.source;
        const view = child.value;
        const target = targetOf(element);

        if (! source || ! view || ! target) {
            return;
        }

        if (isReadOnly(target)) {
            return explain(source, target);
        }

        startTextEdit(
            element,
            source,
            target,
            textLabel(target, source, view, t('notSavedToCode')),
        );
    }

    // A text row in the layer tree starts the same edit as a double-click on the canvas.
    async function editRow(target: SelectionTarget, key: string): Promise<void> {
        if (busy.value) {
            return;
        }

        pick(target.layer, target.child);
        await nextTick();
        const element = textElement(target, key);

        if (element) {
            editHit(element);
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

    return {
        activeText,
        sidebarPage,
        inspectorLayer,
        doubleClick,
        editRow,
    };
}
