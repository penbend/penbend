<script setup lang="ts">
import {
    File,
    Hand,
    Maximize2,
    Minus,
    Monitor,
    MousePointer2,
    Plus,
    Smartphone,
    Tablet,
    Workflow,
    X,
} from '@lucide/vue';
import { computed, onMounted, onUnmounted, ref, shallowReactive } from 'vue';

import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter';
import { DialogSurface, InputControl, SelectControl, ToolButton } from '../controls';
import { type Field, keyFor, previewFor, previews } from '../preview/session';
import { comparePage, localCatalog } from '../preview/vite';
import ImpactFrame from './ImpactFrame.vue';
import { useImpactCamera } from './useImpactCamera';

import type { Instance, Layer, PropValue } from '../../core/model';

const props = defineProps<{
    source: Instance;
    contexts: Layer[];
    colors?: Record<string, string>;
}>();
defineEmits<{ close: [] }>();
const pages =
    localCatalog.value?.entries.filter(
        (entry) =>
            entry.type === 'page' &&
            entry.path !== props.source.path &&
            isReact(entry.path) === isReact(props.source.path),
    ) ?? [];
const sizes = [
    { icon: Smartphone, width: 390 },
    { icon: Tablet, width: 768 },
    { icon: Monitor, width: 1440 },
];
const camera = useImpactCamera();
const width = ref(768);
const index = ref(0);
const fields = ref<Field[]>([]);
const contextIds = ref<Record<number, string>>({});
const choices = computed(() =>
    props.contexts.filter(
        (layer) =>
            layer.source?.vite === props.source.vite &&
            layer.source?.path === pages[index.value]?.path,
    ),
);

function changeContext(event: Event): void {
    const currentIndex = index.value;
    const id = (event.target as HTMLSelectElement).value;
    contextIds.value[currentIndex] = id;
    values.value[currentIndex] = {
        ...choices.value.find((layer) => layer.id === id)?.source?.values,
    };
    fields.value = [];
    delete results[currentIndex];
    void check(currentIndex);
}

// The page of the application that the chosen canvas layer shows.
const address = computed(
    () =>
        choices.value.find((layer) => layer.id === contextIds.value[index.value])?.source?.address,
);
const empty = {};
const values = ref<Record<number, Record<string, PropValue>>>({});
const version = previews.get(keyFor(props.source))?.version;
const reviewed = previewFor(props.source)?.version;

type Result = Awaited<ReturnType<typeof comparePage>>;

const results = shallowReactive<Record<number, Result | { error: string }>>({});
const current = computed(() => results[index.value]);
const busy = ref(-1);
const remaining = computed(() => pages.length - Object.keys(results).length);
let closed = false;

async function check(start?: number): Promise<void> {
    if (busy.value !== -1 || ! version) {
        return;
    }

    const batch =
        start === undefined
            ? pages
                  .map((_, index) => index)
                  .filter((index) => ! results[index])
                  .slice(0, 4)
            : [start];

    for (const currentIndex of batch) {
        if (closed) {
            return;
        }

        busy.value = currentIndex;

        try {
            results[currentIndex] = await comparePage(
                props.source,
                version,
                reviewed,
                pages[currentIndex],
                props.contexts.find((layer) => layer.id === contextIds.value[currentIndex])?.source,
            );
        } catch (currentError) {
            results[currentIndex] = { error: errorMessage(currentError) };
        }
    }

    busy.value = -1;
}

function select(currentIndex: number): void {
    if (currentIndex === index.value) {
        return;
    }

    fields.value = [];
    index.value = currentIndex;

    if (! results[currentIndex] && busy.value === -1) {
        void check(currentIndex);
    }
}

function status(index: number): string {
    const result = results[index];

    if (busy.value === index) {
        return 'Checking…';
    }

    if (! result) {
        return 'Unchecked';
    }

    if ('error' in result) {
        return 'Failed';
    }

    return {
        none: 'No import found',
        direct: 'Direct',
        indirect: 'Indirect',
        dynamic: 'Lazy import',
    }[result.relation];
}

function toggle(key: string, checked: boolean): void {
    values.value[index.value] = { ...values.value[index.value], [key]: checked };
}

onMounted(() => {
    void check();
});
onUnmounted(() => {
    closed = true;
});
</script>
<template>
  <DialogSurface
    modal
    class="impact"
    :aria-label="$t('componentImpact')"
    @cancel.prevent="$emit('close')"
  >
    <div class="bar">
      <Workflow :size="18" /><strong>{{ $t('componentImpact') }}</strong><span class="filename">{{ source.path }}</span><ToolButton
        :aria-label="$t('closeImpact')"
        @click="$emit('close')"
      >
        <X />
      </ToolButton>
    </div>
    <div class="space">
      <nav>
        <div class="navtitle">
          <strong>{{ $t('projectPages') }}</strong><span>{{ pages.length - remaining }} / {{ pages.length }}</span>
        </div>
        <ToolButton
          v-for="(page, i) in pages"
          :key="page.path"
          :tooltip="page.path"
          class="page"
          :class="{ active: i === index }"
          @click="select(i)"
        >
          <File :size="15" /><span>{{ page.path.split('/').at(-1) }}<small>{{ status(i) }}</small></span>
        </ToolButton>
        <ToolButton
          v-if="remaining && busy === -1"
          @click="check()"
        >
          {{ $t('check') }} {{ Math.min(4, remaining) }} {{ $t('more') }}
        </ToolButton>
        <p v-if="localCatalog?.skipped">
          {{ localCatalog.skipped }} {{ $t('filesSkippedDuringIndexing') }}
        </p>
        <p>{{ $t('checksResolvedImportsRuntimeUsageMayBeMissing') }}</p>
      </nav>
      <div class="workspace">
        <div class="controls">
          <div class="size">
            <ToolButton
              v-for="size in sizes"
              :key="size.width"
              :aria-pressed="width === size.width"
              @click="width = size.width"
            >
              <component :is="size.icon" />{{ size.width }}
            </ToolButton>
          </div>
          <div
            v-if="current && 'before' in current && current.before"
            class="camera-controls"
          >
            <div class="size">
              <ToolButton
                variant="icon"
                :tooltip="$t('interactWithPreview')"
                :active="!camera.hand"
                @click="camera.hand = false"
              >
                <MousePointer2 />
              </ToolButton>
              <ToolButton
                variant="icon"
                :tooltip="$t('panPreviews')"
                :active="camera.hand"
                @click="camera.hand = true"
              >
                <Hand />
              </ToolButton>
            </div>
            <ToolButton
              variant="icon"
              :tooltip="$t('zoomOut')"
              :disabled="camera.scale <= camera.fitScale"
              @click="camera.zoom(camera.scale / 1.25)"
            >
              <Minus />
            </ToolButton>
            <ToolButton
              class="w-14 tabular-nums"
              :tooltip="$t('actualSize')"
              @click="camera.zoom(1)"
            >
              {{ Math.round(camera.scale * 100) }}%
            </ToolButton>
            <ToolButton
              variant="icon"
              :tooltip="$t('zoomIn')"
              :disabled="camera.scale >= camera.maxScale"
              @click="camera.zoom(camera.scale * 1.25)"
            >
              <Plus />
            </ToolButton>
            <ToolButton
              :tooltip="$t('fitPreviews')"
              @click="camera.fit"
            >
              <Maximize2 />{{ $t('fit') }}
            </ToolButton>
          </div>
          <SelectControl
            v-if="choices.length"
            variant="bare"
            :value="contextIds[index] ?? ''"
            :aria-label="$t('pageContext')"
            :disabled="busy !== -1"
            @change="changeContext"
          >
            <option value="">
              {{ $t('savedPage') }}
            </option>
            <option
              v-for="(n, k) in choices"
              :key="n.id"
              :value="n.id"
            >
              {{ $t('canvas') }} {{ n.name }} {{ choices.length > 1 ? k + 1 : '' }}
            </option>
          </SelectControl>
          <label
            v-for="f in fields"
            :key="f.key"
          ><InputControl
            variant="bare"
            type="checkbox"
            :checked="!!(values[index]?.[f.key] ?? f.initial)"
            @change="toggle(f.key, ($event.target as HTMLInputElement).checked)"
          />{{ f.key }}</label>
        </div>
        <div class="stage">
          <p v-if="!pages.length">
            {{ $t('noIndexedVuePagesInThisProject') }}
          </p>
          <p v-if="! (!pages.length) && (!current)">
            {{ busy !== -1 ? 'Building previews…' : 'Page not checked yet.' }}
            <ToolButton
              v-if="busy === -1"
              @click="check(index)"
            >
              {{ $t('checkPage') }}
            </ToolButton>
          </p>
          <p
            v-if="! (!pages.length) && ! (!current) && ('error' in current)"
            class="problem"
          >
            {{ current.error }}
            <ToolButton
              :disabled="busy !== -1"
              @click="check(index)"
            >
              {{ $t('retry') }}
            </ToolButton>
          </p>
          <p v-if="! (!pages.length) && ! (!current) && ! ('error' in current) && (!current.before)">
            {{ $t('noImportFoundRuntimeUsageIsUnverified') }}
          </p>
          <div
            v-if="! (!pages.length) && ! (!current) && ! ('error' in current) && ! (!current.before)"
            :key="index + '-' + width"
            class="pair camera-pair"
            :class="{ solo: !current.after }"
          >
            <ImpactFrame
              :label="$t('current')"
              :camera="camera"
              :width="width"
              :doc="current.before"
              :measurable="current.measurable"
              :overrides="current.overrides"
              :values="values[index] ?? empty"
              :address="address"
              :colors="colors"
              @resize="camera.resize"
              @fields="fields = $event"
            />
            <ImpactFrame
              v-if="current.after"
              :label="$t('draft')"
              :camera="camera"
              :width="width"
              :doc="current.after"
              :measurable="current.measurable"
              :overrides="current.overrides"
              :values="values[index] ?? empty"
              :address="address"
              :colors="colors"
            />
          </div>
        </div>
        <footer>
          {{ contextIds[index] ? 'Canvas page draft' : 'Saved page' }}
          <template v-if="current && 'lines' in current && current.lines?.length">
            {{ $t('dot') }} {{ current.lines.length === 1 ? 'Line' : 'Lines' }}
            {{ current.lines.join(', ') }}
          </template>{{ $t('dot') }}
          {{
            colors && Object.keys(colors).length
              ? 'Canvas colors on both sides'
              : 'Saved colors'
          }}
          {{ $t('dot') }}
          {{
            source.structure || Object.keys(source.nested ?? {}).length
              ? 'Shared source draft'
              : 'Edit the component source to compare'
          }}
          {{ $t('noFilesWritten') }}
        </footer>
      </div>
    </div>
  </DialogSurface>
</template>
<style scoped src="./compare.css"></style>

<style scoped>
.camera-controls {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    order: 1;
}
.camera-controls .size {
    margin-right: 8px;
}
.camera-controls .size button {
    padding: 0 7px;
}
.camera-controls svg {
    width: 15px;
    height: 15px;
}
.camera-pair {
    height: 100%;
    min-height: 240px;
    grid-auto-rows: minmax(0, 1fr);
}
@media (max-width: 850px) {
    .camera-pair:not(.solo) {
        min-height: 500px;
    }
}
</style>
