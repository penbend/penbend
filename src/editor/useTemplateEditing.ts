import { computed, type ComputedRef, type Ref, ref, type ShallowRef, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { componentName, startSource, templateId } from '../core/instanceChanges';
import {
    absolute,
    blockedLayer,
    type Box,
    type Instance,
    type Layer,
    node,
    type Page,
    type Point,
} from '../core/model';
import { errorMessage } from '../core/utilities';
import { componentIn, type Site, targets } from '../frameworks/shared/nested';
import {
    type Destinations,
    destinations,
    duplicateEdits,
    resolveDraft,
    type Step,
} from '../frameworks/shared/structure';
import { type DropItem, dropTarget, type DropTarget } from './canvas/templateDrag';
import { mounted } from './componentFocus';
import {
    activate,
    builtPreview,
    childViews,
    keyFor,
    previewFor,
    previews,
} from './preview/session';
import { startComponent } from './preview/startComponent';
import { buildVariant, renderVite } from './preview/vite';

import type { Canvas } from './canvas/useCanvas';
import type { ComponentFrame } from './canvas/usePlacement';

export interface TemplateDrag {
    frame?: ComponentFrame;
    // The image layer that gets a new picture.
    replaced?: { id: string; name: string; marker: Box };
    // The drop makes a layer on the open canvas.
    open?: boolean;
    point: Point;
    target?: DropTarget;
    layerId?: string;
    origin?: Point;
    copy?: boolean;
    component?: string;
}

interface TemplateEditing {
    site: ComputedRef<Site | undefined>;
    options: ComputedRef<Destinations | undefined>;
    drag: ShallowRef<TemplateDrag | undefined>;
    busy: Ref<boolean>;
    failure: Ref<string>;
    run: (step: Step | Step[], consumedFrame?: string) => Promise<void>;
    pointerDown: (event: PointerEvent) => void;
    aim: (
        event: MouseEvent,
        component: string,
        item: DropItem,
        accepts: (source: Instance) => boolean,
        frames?: boolean,
    ) => Layer | undefined;
    insertComponent: (
        component: Instance,
        event?: PointerEvent,
        frame?: Page,
        addToCanvas?: () => void,
    ) => void;
    insertion: ComputedRef<{ site: Site; placement: 'inside' | 'after' } | undefined>;
}

export function useTemplateEditing(
    canvas: Canvas,
    changed: (source: Instance, focus: string, consumedFrame?: string) => void,
): TemplateEditing {
    const { t } = useI18n();
    const { layer, box, selected, childId, begin, pan, drawing, position, capture, toast } = canvas;
    const source = computed(() => layer.value?.source);
    const entry = computed(
        () => (source.value?.vite && previewFor(source.value)?.entry) || undefined,
    );
    const site = computed(
        () => entry.value && targets(entry.value).find((site) => site.id === childId.value),
    );
    const options = computed(
        () => entry.value && site.value && destinations(entry.value, site.value),
    );
    const busy = ref(false);
    const failure = ref('');
    const drag = shallowRef<TemplateDrag>();
    const insertion = computed(() => {
        if (! entry.value) {
            return;
        }

        const all = new Map(targets(entry.value).map((item) => [item.id, item]));

        // A selected layer that takes nothing leaves it to the layer around it.
        for (
            let item = childId.value ? all.get(templateId(childId.value)) : undefined;
            item;
            item = item.selectionParent ? all.get(item.selectionParent) : undefined
        ) {
            if (item.place?.close !== undefined) {
                return { site: item, placement: 'inside' as const };
            }

            if (item.place?.after) {
                return { site: item, placement: 'after' as const };
            }
        }

        if (childId.value) {
            return;
        }

        const roots = [...all.values()].filter(
            ({ place, selectionParent }) => place?.close !== undefined && ! selectionParent,
        );

        if (roots.length === 1) {
            return { site: roots[0], placement: 'inside' as const };
        }

        return undefined;
    });
    watch([selected, childId], () => {
        failure.value = '';
    });

    async function run(step: Step | Step[], consumedFrame?: string): Promise<void> {
        const current = source.value;
        const original = entry.value;

        if (! current || ! original || busy.value) {
            return;
        }

        const base = previews.get(keyFor(current));

        if (! base?.version || ! base.entry) {
            return;
        }

        const currentIds = new Set(targets(original).map((site) => site.id));
        const previous = current.structure?.steps ?? [];
        const changes = Array.isArray(step) ? step : [step];
        const structure = { version: base.version, steps: [...previous, ...changes] };
        const first = changes[0];
        let focus;

        if (
            first.kind === 'extract' ||
            first.kind === 'duplicate' ||
            first.kind === 'insert' ||
            first.kind === 'wrap' ||
            first.kind === 'component' ||
            (first.kind === 'image' && first.placement !== 'replace')
        ) {
            focus = 'n' + previous.length;
        } else if (first.kind === 'defaults') {
            focus = '';
        } else if (first.kind === 'remove') {
            focus = options.value?.parent?.id ?? '';
        } else {
            focus = first.id;
        }

        busy.value = true;
        failure.value = '';

        try {
            if (Object.keys(current.nested ?? {}).some((id) => ! currentIds.has(id))) {
                throw new Error('Resolve stale nested edits before changing the template.');
            }

            if (structure.steps.length > 60) {
                throw new Error('Review up to 60 template operations at once.');
            }

            // A component that is open on its page shows in the document of that page.
            const draft = await buildVariant(
                base,
                structure,
                mounted(canvas.focus.value) ? 'layers' : undefined,
            );

            if (
                ! draft.entry ||
                source.value !== current ||
                base.version !== previews.get(keyFor(current))?.version
            ) {
                return;
            }

            const values = current.nested ?? {};
            const edits =
                first.kind === 'duplicate'
                    ? duplicateEdits(original, first.id, previous.length, values)
                    : values;
            const result = resolveDraft(base.entry, draft.entry, structure, edits, focus);
            changed(
                { ...current, structure: result.structure, nested: result.nested },
                result.focus,
                consumedFrame,
            );
        } catch (error) {
            if (source.value !== current) {
                return;
            }

            failure.value = errorMessage(error);

            if (consumedFrame) {
                canvas.pick(consumedFrame);
            }

            if (! canvas.right.value || ['extract', 'component', 'image'].includes(first.kind)) {
                toast(failure.value.slice(0, 160));
            }
        } finally {
            busy.value = false;
        }
    }

    // Show the place of a drop: a frame, a slot, or a layer of the page under the pointer.
    function aim(
        event: MouseEvent,
        component: string,
        item: DropItem,
        accepts: (source: Instance) => boolean,
        frames = true,
    ): Layer | undefined {
        const point = position(event);
        // Resize and spacing handles can sit on top of the actual drop target.
        const layerId = document
            .elementsFromPoint(event.clientX, event.clientY)
            .find(
                (element) =>
                    element.matches('[data-layer]:not(.board-name)') &&
                    canvas.stage.value?.contains(element),
            )
            ?.getAttribute('data-layer');
        const hit = layerId && node(canvas.page.value, layerId);
        drag.value = { point, component };

        if (! hit || blockedLayer(canvas.page.value, hit.id)) {
            return;
        }

        const destination = frames ? canvas.componentFrame(hit.id, point) : undefined;

        if (destination) {
            drag.value = { ...drag.value, frame: destination };
        }

        if (destination?.slotName || ! hit.source || ! accepts(hit.source)) {
            return hit;
        }

        const origin = canvas.measure(hit.id) ?? absolute(canvas.page.value, hit.id);
        const template = previewFor(hit.source)?.entry;
        const views = childViews.get(hit.id);
        const x = point.x - origin.x;
        const y = point.y - origin.y;

        if (template && views && x >= 0 && y >= 0 && x <= hit.w && y <= hit.h) {
            drag.value = {
                ...drag.value,
                origin,
                layerId: hit.id,
                target: dropTarget(template, views, item, { x, y }),
            };
        }

        return hit;
    }

    function insertComponent(
        component: Instance,
        event?: PointerEvent,
        frame?: Page,
        addToCanvas?: () => void,
    ): undefined {
        if (busy.value || ! component.vite) {
            return;
        }

        const path = component.path.split('/').slice(1).join('/');
        const { exportName } = component;
        const name = componentName(component);

        // The preview tells if the component needs a text. Without it, the component still goes in.
        async function firstText(): Promise<string | undefined> {
            const preview = builtPreview(component) ?? (await renderVite(component));

            const inputs = preview.entry && componentIn(preview.entry, component.exportName);

            return startSource(component, inputs).slots?.default;
        }

        async function add(layerId: string, steps: Step[]): Promise<void> {
            canvas.library.value = false;
            canvas.tool();
            canvas.pick(layerId);
            canvas.tab.value = 'Design';
            const child = childId.value;
            const content = frame ? { frame } : { text: await firstText().catch(() => undefined) };

            // The person can choose another layer in the meantime.
            if (selected.value === layerId && childId.value === child) {
                await run(
                    steps.map((step) =>
                        step.kind === 'component' ? { ...step, ...content } : step,
                    ),
                );
            }
        }

        async function placeInFrame(destination: ComponentFrame): Promise<void> {
            const original = canvas.basePage.value;
            const stage = canvas.stage.value;

            function current(): boolean | undefined {
                return (
                    stage?.isConnected &&
                    canvas.basePage.value === original &&
                    ! canvas.interacting()
                );
            }

            busy.value = true;
            canvas.library.value = false;
            failure.value = '';

            try {
                const preview = builtPreview(component) ?? (await renderVite(component));

                if (! current()) {
                    return;
                }

                const initial = await startComponent(component, preview, destination.box.w);

                if (! current()) {
                    return;
                }

                if (! builtPreview(component)) {
                    activate(preview);
                }

                canvas.addToFrame(destination, initial);
            } catch (error) {
                if (current()) {
                    toast(errorMessage(error).slice(0, 160));
                }
            } finally {
                busy.value = false;
            }
        }

        function addHere(): undefined {
            const destination = ! frame && canvas.componentFrame(selected.value);

            if (destination) {
                return void placeInFrame(destination);
            }

            const anchor = insertion.value;

            if (
                ! anchor ||
                ! source.value ||
                source.value.vite !== component.vite ||
                source.value.path === component.path
            ) {
                canvas.library.value = false;

                if (addToCanvas) {
                    addToCanvas();

                    return;
                }

                toast(
                    source.value?.path === component.path
                        ? t('recursiveComponent')
                        : t('selectFrameTarget'),
                );

                return;
            }

            void add(selected.value, [
                {
                    kind: 'component',
                    id: anchor.site.id,
                    path,
                    exportName,
                    placement: anchor.placement,
                },
            ]);
        }

        if (! event) {
            return addHere();
        }

        if (event.button !== 0) {
            return;
        }

        capture(
            event,
            (ev) => {
                if (ev.pointerId !== event.pointerId) {
                    return;
                }

                if (
                    ! drag.value &&
                    Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) < 4
                ) {
                    return;
                }

                aim(
                    ev,
                    name,
                    { path, exportName },
                    (source) => source.vite === component.vite && source.path !== component.path,
                    ! frame,
                );
            },
            (abort) => {
                const active = drag.value;
                drag.value = undefined;

                if (abort) {
                    return;
                }

                if (! active) {
                    return addHere();
                }

                if (active.layerId && active.target) {
                    void add(active.layerId, active.target.steps);
                } else if (active.frame) {
                    void placeInFrame(active.frame);
                }
            },
        );
    }

    function pointerDown(event: PointerEvent): void {
        const element = event.target as HTMLElement;

        if (element.closest('.float,button,textarea,.blank-tools')) {
            return;
        }

        canvas.point();

        if (pan.value || drawing.value || event.button !== 0 || element.closest('.corner')) {
            return begin(event);
        }

        const hit = canvas.targetAt(element, event.metaKey || event.ctrlKey ? 'deep' : 'shallow');

        if (! hit?.child) {
            return begin(event, hit?.layer);
        }

        if (busy.value) {
            return;
        }

        canvas.pick(hit.layer, hit.child);
        const root = box.value;
        const template = entry.value;
        const views = childViews.get(hit.layer);
        const id = hit.child;

        if (! root || ! views || ! template) {
            return;
        }

        if (event.altKey && site.value?.tree?.duplicateBlocked) {
            return toast(t('duplicateWithReferences'));
        }

        const movable = !! options.value?.parent;
        capture(
            event,
            (ev) => {
                if (ev.pointerId !== event.pointerId) {
                    return;
                }

                if (
                    ! drag.value &&
                    Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) < 4
                ) {
                    return;
                }

                const point = position(ev);
                const x = point.x - root.x;
                const y = point.y - root.y;
                const target =
                    movable && x >= 0 && y >= 0 && x <= root.w && y <= root.h
                        ? dropTarget(template, views, id, { x, y })
                        : undefined;

                if (event.altKey && target) {
                    const copyId = 'n' + (source.value?.structure?.steps.length ?? 0);
                    const steps = target.steps.map((step) => ({ ...step, id: copyId }));

                    // The duplicate starts one slot later. Moving it left must cross the original too.
                    if (steps[0]?.kind === 'up') {
                        steps.push({ kind: 'up', id: copyId });
                    }

                    target.steps = [{ kind: 'duplicate', id }, ...steps];
                }

                drag.value = { point, target, copy: event.altKey };
            },
            (abort) => {
                const active = drag.value;
                drag.value = undefined;

                if (
                    abort ||
                    ! active ||
                    entry.value !== template ||
                    childId.value !== id ||
                    selected.value !== root.id
                ) {
                    return;
                }

                if (active.target) {
                    void run(active.target.steps);
                } else if (! movable) {
                    toast(t('fixedTemplateLayer'));
                }
            },
        );
    }

    return {
        site,
        options,
        drag,
        busy,
        failure,
        run,
        pointerDown,
        aim,
        insertComponent,
        insertion,
    };
}
