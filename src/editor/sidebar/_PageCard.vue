<script setup lang="ts">
import { onMounted, onUnmounted, ref, useTemplateRef } from 'vue';

import { InputControl, Skeleton } from '../controls';
import { rememberStop } from '../preview/apps';
import { renderVite } from '../preview/vite';
import PreviewFrame from '../review/PreviewFrame.vue';
import { keepPicture, releasePicture, whenFree } from './pagePictures';

import type { Instance } from '../../core/model';

const props = defineProps<{ label: string; source: Instance; checked: boolean }>();
const emit = defineEmits<{ toggle: []; height: [number] }>();
const card = useTemplateRef('card');
const doc = ref('');
const error = ref('');
const isReady = ref(false);
let request: AbortController | undefined;
let observer: IntersectionObserver;

async function show(): Promise<void> {
    const current = new AbortController();
    request = current;
    error.value = '';

    try {
        const preview = await whenFree(current.signal, () => renderVite(props.source));

        if (! current.signal.aborted) {
            doc.value = preview.document;
        }
    } catch (currentError) {
        if (! current.signal.aborted) {
            error.value = (currentError as Error).message;
        }
    }
}

function drop(): void {
    request?.abort(new Error('The page left the screen.'));
    request = undefined;
    doc.value = '';
    isReady.value = false;
}

onMounted(() => {
    observer = new IntersectionObserver(
        (entries) => {
            // A busy browser can report more than one place. The last one is the place of now.
            if (entries.at(-1)!.isIntersecting) {
                releasePicture(drop);

                if (! request) {
                    void show();
                }
            } else if (isReady.value) {
                keepPicture(drop);
            } else {
                // A browser stops a frame outside the screen, so this one starts again later.
                drop();
            }
        },
        { root: card.value!.closest('[data-pages]') },
    );
    observer.observe(card.value!);
});
onUnmounted(() => {
    observer.disconnect();
    releasePicture(drop);
    drop();
});
</script>
<template>
  <label
    ref="card"
    class="grid min-w-0 cursor-pointer grid-cols-1 content-start gap-2"
    :data-tooltip="source.path"
  >
    <span
      class="relative block aspect-3/2 overflow-hidden rounded-lg border"
      :class="[
        checked ? 'border-accent outline-2 outline-accent' : 'border-line',
        isReady || error ? 'bg-white' : 'bg-canvas',
      ]"
    >
      <PreviewFrame
        v-if="doc"
        bare
        class="pointer-events-none"
        :class="{ 'opacity-0': !isReady }"
        :doc="doc"
        :label="label"
        :width="1440"
        @height="emit('height', $event)"
        @ready="isReady = $event"
        @stopped="rememberStop(source)"
      />
      <span
        v-if="!isReady && !error"
        class="absolute inset-0"
      >
        <Skeleton class="h-full rounded-none" />
      </span>
      <span
        v-if="error"
        class="block p-3 text-caption text-neutral-600"
      >{{ error }}</span>
    </span>
    <span class="flex items-center gap-2">
      <InputControl
        type="checkbox"
        variant="bare"
        class="shrink-0"
        :checked="checked"
        @change="emit('toggle')"
      />
      <span class="truncate">{{ label }}</span>
    </span>
  </label>
</template>
