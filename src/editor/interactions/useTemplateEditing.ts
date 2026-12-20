import { computed, ref, shallowRef, watch } from 'vue';

import { absolute, blockedLayer, type Instance, node, type Point } from '../../core/model';
import { targets } from '../../frameworks/vue/nested';
import { destinations, duplicateEdits, resolveDraft, type Step } from '../../frameworks/vue/structure';
import { measureComponent } from '../preview/measureComponent';
import { activate, childViews, keyFor, previewFor, previews } from '../preview/session';
import { buildVariant, renderVite } from '../preview/vite';
import { dropTarget, type DropTarget } from './templateDrag';

import type { useCanvas } from '../canvas/useCanvas';

export function useTemplateEditing(
    canvas: ReturnType<typeof useCanvas>,
    changed: (source: Instance, focus: string, consumedFrame?: string) => void,
) {
    const { layer, box, selected, childId, begin, pan, drawing, position, capture, toast } = canvas;
    const source = computed(() => layer.value?.source);
    const entry = computed(() => (source.value?.vite && previewFor(source.value)?.entry) || undefined);
    const site = computed(() => entry.value && targets(entry.value).find((s) => s.id === childId.value));
    const options = computed(() => entry.value && site.value && destinations(entry.value, site.value));
    const busy = ref(false);
    const failure = ref('');
    type FrameTarget = NonNullable<ReturnType<typeof canvas.componentFrame>>
    const drag = shallowRef<{
        frame?: FrameTarget
        point: Point
        target?: DropTarget
        layerId?: string
        origin?: Point
        copy?: boolean
        component?: string
    }>();
    const insertion = computed(() => {
        if (! entry.value) return;
        if (site.value?.tree?.close !== undefined)
            return { site: site.value, placement: 'inside' as const };
        if (site.value && options.value?.parent) return { site: site.value, placement: 'after' as const };
        if (childId.value) return;
        const roots = entry.value.elements.filter(
            (s) => s.tree?.parent === - 1 && s.tree.close !== undefined,
        );
        if (roots.length === 1) return { site: roots[0], placement: 'inside' as const };
        return undefined;
    });
    watch([selected, childId], () => {
        failure.value = '';
    });

    async function run(step: Step | Step[], consumedFrame?: string) {
        const current = source.value;
        const original = entry.value;
        if (! current || ! original || busy.value) return;
        const base = previews.get(keyFor(current));
        if (! base?.version || ! base.entry) return;
        const currentIds = new Set(targets(original).map((s) => s.id));
        const previous = current.structure?.steps ?? [];
        const changes = Array.isArray(step) ? step : [step];
        const structure = { version: base.version, steps: [...previous, ...changes] };
        const first = changes[0];
        const focus =
            first.kind === 'extract' ||
            first.kind === 'duplicate' ||
            first.kind === 'insert' ||
            first.kind === 'wrap' ||
            first.kind === 'component'
                ? 'n' + previous.length
                : first.kind === 'defaults'
                  ? ''
                  : first.kind === 'remove'
                    ? (options.value?.parent?.id ?? '')
                    : first.id;
        busy.value = true;
        failure.value = '';
        try {
            if (Object.keys(current.nested ?? {}).some((id) => ! currentIds.has(id)))
                throw Error('Resolve stale nested edits before changing the template.');
            if (structure.steps.length > 60) throw Error('Review up to 60 template operations at once.');
            const draft = await buildVariant(base, structure);
            if (! draft.entry || source.value !== current || base !== previews.get(keyFor(current)))
                return;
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
        } catch (e) {
            if (source.value !== current) return;
            failure.value = e instanceof Error ? e.message : String(e);
            if (consumedFrame) canvas.pick(consumedFrame);
            if (! canvas.right.value || first.kind === 'extract' || first.kind === 'component')
                toast(failure.value.slice(0, 160));
        } finally {
            busy.value = false;
        }
    }

    function insertComponent(component: Instance, e?: PointerEvent, frame?: import('../../core/model').Page) {
        if (busy.value || ! component.vite) return;
        const path = component.path.split('/').slice(1).join('/');
        const name = path.split('/').at(- 1)!.slice(0, - 4);
        function add(layerId: string, steps: Step[]) {
            canvas.library.value = false;
            canvas.tool();
            canvas.pick(layerId);
            canvas.tab.value = 'Design';
            void run(
                frame
                    ? steps.map((step) => (step.kind === 'component' ? { ...step, frame } : step))
                    : steps,
            );
        }
        async function placeInFrame(dest: FrameTarget) {
            const original = canvas.basePage.value;
            const stage = canvas.stage.value;
            const key = keyFor(component);
            const source = { ...component, values: {} };
            const current = () =>
                stage?.isConnected && canvas.basePage.value === original && ! canvas.interacting();
            busy.value = true;
            canvas.library.value = false;
            failure.value = '';
            try {
                const preview = previews.get(key) ?? (await renderVite(source, false));
                if (! current()) return;
                const size = await measureComponent(preview, dest.box.w);
                if (! current()) return;
                if (! previews.has(key)) activate(preview);
                canvas.addToFrame(dest, { source, name, ...size });
            } catch (error) {
                if (current()) toast(String(error).slice(0, 160));
            } finally {
                busy.value = false;
            }
        }
        function addHere() {
            const dest = ! frame && canvas.componentFrame(selected.value);
            if (dest) return void placeInFrame(dest);
            const anchor = insertion.value;
            if (
                ! anchor ||
                ! source.value ||
                source.value.vite !== component.vite ||
                source.value.path === component.path
            ) {
                canvas.library.value = false;
                toast(
                    source.value?.path === component.path
                        ? 'A component cannot include itself.'
                        : 'Select a frame or drag onto a frame or Vue page.',
                );
                return;
            }
            add(selected.value, [
                { kind: 'component', id: anchor.site.id, path, placement: anchor.placement },
            ]);
        }
        if (! e) return addHere();
        if (e.button !== 0) return;
        capture(
            e,
            (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                if (! drag.value && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
                const point = position(ev);
                // Resize and spacing handles can sit on top of the actual drop target.
                const layerId = document
                    .elementsFromPoint(ev.clientX, ev.clientY)
                    .find(
                        (el) =>
                            el.matches('[data-layer]:not(.board-name)') &&
                            canvas.stage.value?.contains(el),
                    )
                    ?.getAttribute('data-layer');
                const hit = layerId && node(canvas.page.value, layerId);
                drag.value = { point, component: name };
                if (! hit || blockedLayer(canvas.page.value, hit.id)) return;
                const dest = ! frame && canvas.componentFrame(hit.id, point);
                if (dest) drag.value = { ...drag.value, frame: dest };
                if (dest && dest.slotName) return;
                if (
                    ! hit.source ||
                    hit.source.vite !== component.vite ||
                    hit.source.path === component.path
                )
                    return;
                const origin = canvas.measure(hit.id) ?? absolute(canvas.page.value, hit.id);
                const template = previewFor(hit.source)?.entry;
                const views = childViews.get(hit.id);
                const x = point.x - origin.x,
                    y = point.y - origin.y;
                if (! template || ! views || x < 0 || y < 0 || x > hit.w || y > hit.h) return;
                drag.value = {
                    ...drag.value,
                    origin,
                    layerId: hit.id,
                    target: dropTarget(template, views, { path }, { x, y }),
                };
            },
            (abort) => {
                const active = drag.value;
                drag.value = undefined;
                if (abort) return;
                if (! active) return addHere();
                if (active.layerId && active.target) add(active.layerId, active.target.steps);
                else if (active.frame) void placeInFrame(active.frame);
            },
        );
    }

    function pointerDown(e: PointerEvent) {
        const el = e.target as HTMLElement;
        if (el.closest('.float,button,textarea,.blank-tools')) return;
        canvas.point();
        if (pan.value || drawing.value || e.button !== 0 || el.closest('.corner')) return begin(e);
        const hit = canvas.targetAt(el, e.metaKey || e.ctrlKey ? 'deep' : 'shallow');
        if (! hit?.child) return begin(e, hit?.layer);
        if (busy.value) return;
        canvas.pick(hit.layer, hit.child);
        const root = box.value;
        const template = entry.value;
        const views = childViews.get(hit.layer);
        const id = hit.child;
        if (! root || ! views || ! template) return;
        if (e.altKey && site.value?.tree?.duplicateBlocked)
            return toast('Cannot duplicate a layer with IDs, keys or refs.');
        const movable = !! options.value?.parent;
        capture(
            e,
            (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                if (! drag.value && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
                const point = position(ev);
                const x = point.x - root.x,
                    y = point.y - root.y;
                const target =
                    movable && x >= 0 && y >= 0 && x <= root.w && y <= root.h
                        ? dropTarget(template, views, id, { x, y })
                        : undefined;
                if (e.altKey && target) {
                    const copyId = 'n' + (source.value?.structure?.steps.length ?? 0);
                    const steps = target.steps.map((s) => ({ ...s, id: copyId }));
                    // The duplicate starts one slot later. Moving it left must cross the original too.
                    if (steps[0]?.kind === 'up') steps.push({ kind: 'up', id: copyId });
                    target.steps = [{ kind: 'duplicate', id }, ...steps];
                }
                drag.value = { point, target, copy: e.altKey };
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
                )
                    return;
                if (active.target) void run(active.target.steps);
                else if (! movable) toast('This template layer is fixed. Select a child to move it.');
            },
        );
    }
    return { site, options, drag, busy, failure, run, pointerDown, insertComponent, insertion };
}
