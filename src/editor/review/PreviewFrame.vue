<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue';

import { chosenFonts, usePreviewFonts } from '../fonts/preview';
import { vDocument } from '../preview/frame';
import { type Field, readFields } from '../preview/session';

import type { PropValue } from '../../core/model';
import type { previewEdits } from '../../core/utilities';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{
    actualSize?: boolean;
    // Only the picture, without its name and its size.
    bare?: boolean;
    label: string;
    doc: string;
    // The component to show from a file with more of them.
    component?: string;
    instance?: ReviewFrame;
    componentPreview?: boolean;
    width: number;
    overrides?: ReturnType<typeof previewEdits>;
    colors?: Record<string, string>;
    slots?: Record<string, string>;
    values?: Record<string, PropValue>;
}>();
const emit = defineEmits<{
    fields: [Field[]];
    ready: [done: boolean, error: string];
    height: [number];
    stopped: [];
}>();
const frame = ref<HTMLIFrameElement>();
const fonts = inject(chosenFonts);
const updateFonts = usePreviewFonts(frame);
const pane = ref<HTMLElement>();
const available = ref(0);
const loaded = ref(false);
const overflow = ref(false);
const error = ref('');
// A part that failed leaves the rest of the preview. A review must not hide that.
const failure = ref('');
const scale = computed(() => (props.actualSize ? 1 : Math.min(1, available.value / props.width)));
const measured = ref<number>();
const height = computed(() => {
    if (props.componentPreview) {
        return measured.value ?? props.instance?.height ?? 240;
    }

    if (props.width === 390) {
        return 844;
    }

    if (props.width === 768) {
        return 1024;
    }

    return 960;
});
const natural = computed(() => props.componentPreview && (props.instance?.autoHeight ?? true));
let timer: number;
let observer: ResizeObserver;

function send(): void {
    loaded.value = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (error.value = 'Preview did not respond.'), 12000);
    frame.value?.contentWindow?.postMessage(
        {
            action: 'props',
            fonts: Array.from(fonts?.keys() ?? []),
            compare: true,
            ...props.overrides,
            values: JSON.parse(JSON.stringify(props.instance?.values ?? props.values ?? {})),
            slots: { ...(props.instance?.slots ?? props.slots) },
            measureComponent: natural.value,
            fillWidth: props.instance?.fillWidth,
            fillHeight: props.instance?.fillHeight,
            colors: { ...props.colors },
        },
        '*',
    );
}

function receive(event: MessageEvent): void {
    if (
        ! frame.value ||
        event.source !== frame.value.contentWindow ||
        event.origin !== 'null' ||
        ! event.data?.preview
    ) {
        return;
    }

    updateFonts(event.data);

    if (event.data.problem) {
        emit('stopped');
    }

    if (event.data.error) {
        window.clearTimeout(timer);
        error.value = String(event.data.error).slice(0, 200);

        return;
    }

    if (Array.isArray(event.data.failures)) {
        failure.value = String(event.data.failures[0] ?? '').slice(0, 200);

        return;
    }

    if (Array.isArray(event.data.fields)) {
        emit(
            'fields',
            readFields(event.data.fields).filter((field) => field.kind === 'boolean'),
        );
        send();
    }

    if (event.data.compared) {
        window.clearTimeout(timer);
        const height = event.data.componentHeight;

        if (natural.value && Number.isInteger(height) && height > 0 && height <= 9999) {
            measured.value = height;
        }

        emit('height', Number(event.data.height));
        loaded.value = true;
        overflow.value = !! event.data.overflow;
    }
}

watch([loaded, error, failure], () =>
    emit('ready', loaded.value || !! error.value, error.value || failure.value),
);
watch(() => props.values, send, { deep: true });
onMounted(() => {
    window.addEventListener('message', receive);
    observer = new ResizeObserver(([entry]) => {
        available.value = entry.contentRect.width;
    });
    observer.observe(pane.value!);
    timer = window.setTimeout(() => (error.value = 'Preview did not load.'), 12000);
});
onUnmounted(() => {
    window.clearTimeout(timer);
    observer.disconnect();
    window.removeEventListener('message', receive);
});
</script>
<template>
  <div
    ref="pane"
    class="pane"
    :class="{ component: componentPreview, bare }"
  >
    <div
      v-if="!bare"
      class="caption"
    >
      <strong>{{ label }}</strong>
      <span v-if="overflow">{{ $t('horizontalOverflow') }}</span>
      <span v-if="error">{{ $t('failed') }}</span>
      <span
        v-if="!error && failure"
        :data-tooltip="failure"
      >{{ $t('partEmpty') }}</span>
      <span v-if="!error && !loaded">{{ $t('loading') }}</span>
      <span
        v-if="!error && loaded"
        class="size-label"
      >{{ componentPreview ? width + ' × ' + height : width }} {{ $t('px') }}</span>
    </div>
    <p v-if="error">
      {{ error }}
    </p>
    <div
      v-if="! (error)"
      class="paper"
      :style="{
        width: width * scale + 'px',
        height: height * scale + 'px',
        backgroundColor: componentPreview ? instance?.background : undefined,
      }"
    >
      <iframe
        ref="frame"
        v-document="doc"
        :name="component ?? instance?.component"
        referrerpolicy="no-referrer"
        sandbox="allow-scripts"
        :title="label"
        :style="{
          width: width + 'px',
          height: height + 'px',
          transform: 'scale(' + scale + ')',
        }"
      />
    </div>
  </div>
</template>
<style scoped>
.pane {
    min-width: 0;
}
.caption {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    color: var(--preview-ink, var(--ink-ui));
    overflow-wrap: anywhere;
}
.caption strong {
    margin-right: auto;
    font-size: 13px;
}
.caption span {
    font-size: 11px;
    color: var(--warn);
    background: var(--notice-bg);
    padding: 3px 8px;
    border-radius: 20px;
}
.caption .size-label {
    background: var(--preview-label, var(--active));
    color: var(--preview-muted, var(--subtle-ui));
    white-space: nowrap;
}
.paper {
    background: var(--paper);
    border-radius: 4px;
    box-shadow:
        0 1px 5px var(--shadow-soft),
        0 0 0 1px var(--shadow-soft);
    margin: auto;
    overflow: hidden;
}
.component {
    display: flex;
    flex-direction: column;
    padding: 0 24px 36px;
}
.component .caption {
    margin: 0 -24px 36px;
}
.component .paper {
    box-sizing: content-box;
    background: transparent;
    border-radius: 12px;
    box-shadow: none;
    border: 24px solid transparent;
    flex: none;
    align-self: center;
    margin-inline: -24px;
    max-width: none;
}
iframe {
    /* With the scheme of the dialog, the browser puts white behind a transparent page. */
    color-scheme: normal;
    transform-origin: top left;
    display: block;
    border: 0;
    max-width: none;
}
p {
    color: var(--warning);
    overflow-wrap: anywhere;
}
.bare p {
    /* This text is on the white of a page. */
    margin: 14px;
    color: #525252;
}
</style>
