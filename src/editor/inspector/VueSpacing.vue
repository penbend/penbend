<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';

import { editInstance, templateId } from '../../core/instanceChanges';
import { utilityForCascade } from '../../core/utilities';
import { ToolButton } from '../../ui';
import { useInspectorDrag } from '../../ui/composables/useInspectorDrag';
import { stylesheetPropertiesFor } from '../preview/boxModel';
import { type ChildView } from '../preview/session';
import { type Grip, spacingChange, spacingField, spacingGrips } from '../preview/vueSpacing';

import type { Instance } from '../../core/model';

const p = defineProps<{
    scope?: string;
    source: Instance;
    view: ChildView;
    views: ChildView[];
    zoom: number;
}>();
const emit = defineEmits<{ preview: [source?: Instance]; edit: [source: Instance] }>();
const captureOn = ref<HTMLElement>();
const active = ref<{ index: number; label: string }>();
const drag = useInspectorDrag();
const grips = computed(() => spacingGrips(p.view, p.views));

function start(event: PointerEvent, grip: Grip, index: number): void {
    const { view, source, zoom } = p;
    const side = grip.side;
    const list = view.element?.utilities ?? [];
    const values = source.nested?.[templateId(view.id)] ?? {};
    const base = spacingField(
        list.filter((utility) => ! utility.breakpoint),
        values,
        side,
        stylesheetPropertiesFor(view),
    );
    const field = p.scope
        ? list.find(
              (utility) =>
                  utility.breakpoint === p.scope &&
                  ! utility.shadowed &&
                  utility.property ===
                      (base?.property ?? (side.startsWith('gap') ? 'gap' : 'padding')),
          )
        : base;

    if (p.scope && ! field) {
        return;
    }

    let next: Instance | undefined;

    function move(ev: PointerEvent): void {
        const delta =
            (['left', 'right', 'gap-x'].includes(side)
                ? ev.clientX - event.clientX
                : ev.clientY - event.clientY) * (['right', 'bottom'].includes(side) ? -1 : 1);

        if (! active.value && Math.abs(delta) < 2) {
            return;
        }

        const change = spacingChange(side, grip.value + delta / zoom, field, view.element?.spacing);
        const origin = spacingChange(side, grip.value, field, view.element?.spacing);
        next =
            change.value === origin.value
                ? undefined
                : editInstance(source, view.id, { [change.key]: change.value });
        active.value = { index, label: change.label };
        emit('preview', next);
    }

    drag(
        event,
        move,
        (abort) => {
            active.value = undefined;
            emit('preview');

            if (! abort && next && p.view.id === view.id) {
                emit('edit', next);
            }
        },
        captureOn.value,
    );
}

function hug(axis: 'width' | 'height'): void {
    const field = p.view.element?.utilities?.find(
        (utility) =>
            (utility.breakpoint ?? '') === (p.scope ?? '') &&
            utility.property === axis &&
            ! utility.shadowed,
    );
    const name = (p.scope ? p.scope + ':' : '') + (axis === 'width' ? 'w-fit' : 'h-fit');

    if (p.scope && ! field) {
        return;
    }

    const values = p.source.nested?.[templateId(p.view.id)] ?? {};
    const choices =
        field && utilityForCascade(field, values, stylesheetPropertiesFor(p.view)).choices;
    const token = choices?.includes(name + '!') ? name + '!' : name;
    const useClass = choices?.includes(token) && ! (axis in values);
    emit(
        'edit',
        editInstance(
            p.source,
            p.view.id,
            useClass && field
                ? { [field.key]: field.current === token ? undefined : token }
                : { [axis]: 'fit-content' },
        ),
    );
}

onUnmounted(() => {
    if (active.value) {
        emit('preview');
    }
});
</script>
<template>
  <div
    ref="captureOn"
    class="vue-spacing"
    @dblclick.stop
  >
    <ToolButton
      v-for="axis in ['width', 'height'] as const"
      :key="axis"
      :class="['fit', axis]"
      :tooltip="'Double-click to hug ' + axis"
      @pointerdown.stop
      @dblclick.stop="hug(axis)"
    />
    <div
      v-for="(g, i) in grips"
      :key="i"
      class="band"
      :class="{
        active: active?.index === i,
        vertical: ['left', 'right', 'gap-x'].includes(g.side),
      }"
      :style="{
        left: g.area.x + 'px',
        top: g.area.y + 'px',
        width: g.area.w + 'px',
        height: g.area.h + 'px',
      }"
    >
      <ToolButton
        :aria-label="'Drag Vue ' + g.side"
        :tooltip="g.side.startsWith('gap') ? 'Drag gap' : 'Drag ' + g.side + ' padding'"
        :data-vue-spacing="g.side"
        :data-value="g.value"
        @pointerdown.left.stop.prevent="start($event, g, i)"
      />
      <b v-if="active?.index === i">{{ active.label }}</b>
    </div>
  </div>
</template>
<style scoped>
.vue-spacing {
    position: absolute;
    inset: 0;
    pointer-events: none;
}
.band {
    position: absolute;
    display: grid;
    place-items: center;
}
.band button,
.fit {
    position: absolute;
    pointer-events: auto;
    transform: scale(calc(1 / var(--z)));
    min-width: 0;
    min-height: 0;
    padding: 0;
    width: 28px;
    height: 12px;
    cursor: ns-resize;
    touch-action: none;
    display: grid;
    place-items: center;
    background: transparent;
}
.band button:after {
    content: '';
    width: 20px;
    height: 3px;
    border-radius: 4px;
    background: var(--pink);
    box-shadow: 0 0 0 1px #fff9;
}
.vertical button {
    cursor: ew-resize;
    width: 12px;
    height: 28px;
}
.vertical button:after {
    width: 3px;
    height: 20px;
}
.band:has(button:hover),
.band.active {
    background: color-mix(in srgb, var(--pink) 20%, transparent);
}
.band.active b {
    position: absolute;
    z-index: 3;
    transform: scale(calc(1 / var(--z))) translateY(-22px);
    padding: 4px 7px;
    background: var(--pink);
    color: var(--action-ink, white);
    white-space: nowrap;
    font-size: 12px;
    border-radius: 5px;
}
.fit {
    z-index: 2;
    width: 8px;
    height: 8px;
    background: white;
    border: 1px solid var(--pink);
    cursor: pointer;
    transform: translate(-50%, -50%) scale(calc(1 / var(--z)));
    border-radius: 1px;
}
.width {
    left: calc(100% + 6px / var(--z));
    top: 50%;
}
.height {
    left: 75%;
    top: calc(100% + 6px / var(--z));
}
</style>
