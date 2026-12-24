<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue';

import { chosenFonts, usePreviewFonts } from '../fonts/preview';
import { vDocument } from '../preview/frame';
import { type Field, readFields } from '../preview/session';

import type { PropValue } from '../../core/model';
import type { previewEdits } from '../../core/utilities';
import type { ReviewFrame } from './reviewFrame';
import type { ImpactCamera } from './useImpactCamera';

const props = defineProps<{
    camera?: ImpactCamera;
    actualSize?: boolean;
    label: string;
    doc: string;
    standalone?: boolean;
    instance?: ReviewFrame;
    componentPreview?: boolean;
    width: number;
    measurable?: boolean;
    overrides?: ReturnType<typeof previewEdits>;
    colors?: Record<string, string>;
    slots?: Record<string, string>;
    values?: Record<string, PropValue>;
    address?: string;
}>();
const emit = defineEmits<{
    fields: [Field[]];
    ready: [done: boolean, error: string];
    resize: [width: number, height: number, pageWidth: number, pageHeight: number];
}>();
const frame = ref<HTMLIFrameElement>();
const fonts = inject(chosenFonts);
const updateFonts = usePreviewFonts(frame);
const pane = ref<HTMLElement>();
const paper = ref<HTMLElement>();
const available = ref(0);
const count = ref<number>();
const overflow = ref(false);
const error = ref('');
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
    count.value = undefined;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (error.value = 'Preview did not respond.'), 12000);
    frame.value?.contentWindow?.postMessage(
        {
            action: 'props',
            fonts: Array.from(fonts ?? []),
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

    if (event.data.error) {
        window.clearTimeout(timer);
        error.value = String(event.data.error).slice(0, 200);

        return;
    }

    if (Array.isArray(event.data.fields)) {
        emit(
            'fields',
            readFields(event.data.fields).filter((field) => field.kind === 'boolean'),
        );
        send();
    }

    if (Number.isSafeInteger(event.data.impact)) {
        window.clearTimeout(timer);
        const height = event.data.componentHeight;

        if (natural.value && Number.isInteger(height) && height > 0 && height <= 9999) {
            measured.value = height;
        }

        count.value = event.data.impact;
        overflow.value = !! event.data.overflow;
    }
}

watch([count, error], () => emit('ready', count.value !== undefined || !! error.value, error.value));
watch(() => props.values, send, { deep: true });
onMounted(() => {
    window.addEventListener('message', receive);
    observer = new ResizeObserver(([entry]) => {
        const rect = entry.contentRect;

        if (props.camera) {
            emit('resize', rect.width, rect.height, props.width, height.value);
        } else {
            available.value = rect.width;
        }
    });
    observer.observe(props.camera ? paper.value! : pane.value!);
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
    :class="{ framed: camera, component: componentPreview }"
  >
    <div class="caption">
      <strong>{{ label }}</strong>
      <span v-if="overflow">{{ $t('horizontalOverflow') }}</span>
      <span v-if="error">{{ $t('failed') }}</span>
      <span v-if="! (error) && (count === undefined)">{{ $t('loading') }}</span>
      <span
        v-if="! (error) && ! (count === undefined) && (standalone)"
        class="size-label"
      >{{ componentPreview ? width + ' × ' + height : width }} {{ $t('px') }}</span>
      <span v-if="! (error) && ! (count === undefined) && ! (standalone) && (!measurable)">{{ $t('unverifiedRoot') }}</span>
      <span v-if="! (error) && ! (count === undefined) && ! (standalone) && ! (!measurable) && (!count)">{{ $t('noVisibleInstances') }}</span>
      <span
        v-if="! (error) && ! (count === undefined) && ! (standalone) && ! (!measurable) && ! (!count)"
        class="confirmed"
      >{{ count }} {{ $t('visible') }}</span>
    </div>
    <p v-if="error">
      {{ error }}
    </p>
    <div
      v-if="! (error)"
      ref="paper"
      class="paper"
      :class="{ grab: camera?.hand }"
      :tabindex="camera?.hand ? 0 : undefined"
      :aria-label="camera?.hand ? label : undefined"
      :role="camera?.hand ? 'group' : undefined"
      :style="camera ? undefined : {
        width: width * scale + 'px',
        height: height * scale + 'px',
        backgroundColor: componentPreview ? instance?.background : undefined,
      }"
      v-on="camera?.hand ? camera.events : {}"
    >
      <iframe
        ref="frame"
        v-document="{ html: doc, address: instance?.address ?? address }"
        :inert="camera?.hand"
        referrerpolicy="no-referrer"
        sandbox="allow-scripts"
        :title="label"
        :style="{
          width: width + 'px',
          height: height + 'px',
          transform: camera?.transform ?? 'scale(' + scale + ')',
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
.caption .confirmed {
    color: var(--success-ui);
    background: var(--added-bg);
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
.framed {
    display: flex;
    flex-direction: column;
    min-height: 0;
}
.framed .paper {
    position: relative;
    flex: 1;
    margin: 0;
    background: transparent;
    box-shadow: none;
}
.framed iframe {
    position: absolute;
    top: 50%;
    left: 50%;
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--shadow-soft);
}
.grab {
    cursor: grab;
    touch-action: none;
    user-select: none;
}
.grab:active {
    cursor: grabbing;
}
.grab iframe {
    pointer-events: none;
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
</style>
