<script setup lang="ts">
import { Scan } from '@lucide/vue';
import { computed, ref } from 'vue';

import Discover from '../../example/Discover.vue';
import { type Draft, values } from './drafts';

import type { Values } from '../../engine/types';

const props = defineProps<{
    draft: Draft
    title: string
    active: boolean
    selected: string
    pan: boolean
    zoom: number
}>();
const emit = defineEmits<{ pick: [id: string]; move: [edits: Values]; activate: [] }>();
const current = computed(() => ({ ...values(props.draft), ...temp.value }));
const css = (prefix: string) =>
    Object.fromEntries(
        Object.entries(current.value)
            .filter(([k]) => k.startsWith(prefix + '.'))
            .map(([k, v]) => [k.slice(prefix.length + 1), v]),
    );
const box = computed(() =>
    Object.fromEntries(
        ['x', 'y', 'width', 'height'].map((k) => [k, Number(current.value[props.selected + '.' + k])]),
    ),
);
const temp = ref<Values>({});
function begin(e: PointerEvent, corner = '') {
    if (props.pan || e.button !== 0) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.place');
    if (! props.active) {
        emit('activate');
        return;
    }
    const id = corner ? props.selected : el?.id;
    emit('pick', id || '');
    if (! id) return;
    const handle = e.currentTarget as HTMLElement;
    const initial = values(props.draft);
    const get = (k: string) => Number(initial[id + '.' + k]);
    const z = props.zoom;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (event) => {
        const dx = Math.round((event.clientX - e.clientX) / z),
            dy = Math.round((event.clientY - e.clientY) / z);
        if (! corner) {
            temp.value = { [id + '.x']: String(get('x') + dx), [id + '.y']: String(get('y') + dy) };
        } else {
            const left = corner.includes('w'),
                top = corner.includes('n');
            const w = Math.min(3000, Math.max(90, get('width') + (left ? - dx : dx)));
            const h = Math.min(3000, Math.max(90, get('height') + (top ? - dy : dy)));
            temp.value = {
                [id + '.width']: String(w),
                [id + '.height']: String(h),
                [id + '.x']: String(get('x') + (left ? get('width') - w : 0)),
                [id + '.y']: String(get('y') + (top ? get('height') - h : 0)),
            };
        }
    };
    handle.onlostpointercapture = () => {
        handle.onpointermove = null;
        if (Object.keys(temp.value).length) emit('move', temp.value);
        temp.value = {};
    };
}
</script>
<template>
  <div
    class="artboard"
    :class="{ editable: active && !pan }"
    @pointerdown="begin($event)"
  >
    <div class="board-name row">
      <Scan />{{ $t('discover') }} {{ title }}
    </div>
    <Discover
      :values="current"
      :shared="css('card')"
      :style="css('theme')"
    />
    <div
      v-if="active && selected && Number.isFinite(box.x)"
      class="selection"
      :style="{
        left: box.x + 'px',
        top: box.y + 'px',
        width: box.width + 'px',
        height: box.height + 'px',
      }"
    >
      <div
        v-for="k in ['nw', 'ne', 'se', 'sw']"
        :key="k"
        class="corner"
        :style="{
          left: k.includes('e') ? '100%' : '0',
          top: k.includes('s') ? '100%' : '0',
          cursor: k + '-resize',
        }"
        @pointerdown.stop="begin($event, k)"
      />
      <span>{{ box.width }} × {{ box.height }}</span>
    </div>
  </div>
</template>
