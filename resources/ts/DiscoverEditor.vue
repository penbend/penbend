<script setup lang="ts">
import {
    ChevronDown,
    Columns2,
    Component as ComponentIcon,
    Copy,
    Diamond,
    GitBranch,
    Hand,
    Layers,
    Maximize,
    Minus,
    MousePointer2,
    Palette,
    PanelLeft,
    Plus,
    Redo2,
    RotateCcw,
    Scan,
    Undo2,
} from '@lucide/vue';
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import { browserKey } from './browserStorage.ts';
import CanvasPage from './CanvasPage.vue';
import { ControlGroup, InputControl, SegmentedControl, Toolbar, ToolButton, Wordmark } from './design-system';
import { batch, createDraft, type Draft, edit, reconcile, travel, values } from './drafts';
import Inspector from './Inspector.vue';
import { type CanvasAction, changeIndex, initialIndex, readIndex } from './playground/canvasFiles';
import CanvasList from './playground/CanvasList.vue';
import EditorHeader from './playground/EditorHeader.vue';
import InspectorToggle from './playground/InspectorToggle.vue';
import Review from './Review.vue';

import type { FileName, Snapshot, Values } from '../../engine/types.ts';
const Library = defineAsyncComponent(() => import('./catalog/Library.vue'));
const library = ref(false);
const canvases = ref(initialIndex());
const canvasError = ref('');
let saveFailed = false;
try {
    canvases.value = readIndex(localStorage);
} catch {
    canvasError.value = 'Could not load saved canvases. Check browser storage.';
}
function openCanvas(action: CanvasAction | { type: 'clear' }) {
    if (action.type !== 'new' && action.type !== 'open') return;
    if (saveFailed) throw Error('Discover has unsaved edits. Check browser storage before switching.');
    changeIndex(localStorage, action);
    location.hash = 'playground';
}

const key = browserKey('drafts.v1');
const tabs = ['Design', 'Components', 'Theme'];
const tab = ref('Design'),
    selected = ref('coast'),
    left = ref(true),
    right = ref(true),
    expanded = ref(true);
const stage = ref<HTMLElement>(),
    hand = ref(false),
    space = ref(false),
    compare = ref(false),
    review = ref(false);
const scale = ref(1),
    tx = ref(0),
    ty = ref(0);
const pan = computed(() => space.value || hand.value);
const disk = ref<Snapshot>(),
    drafts = ref<Draft[]>([]),
    index = ref(0);
const draft = computed(() => drafts.value[index.value]);
const fields = computed(() => values(draft.value));
const count = computed(() => Object.keys(draft.value.edits).length);
const cards = computed(() =>
    Object.keys(fields.value)
        .filter((k) => k.endsWith('.country'))
        .map((k) => k.split('.')[0]),
);
const boards = computed(() =>
    compare.value ? [createDraft(disk.value!), ...drafts.value] : [draft.value],
);
const busy = ref(false),
    error = ref(''),
    notice = ref(''),
    loaded = ref(false);
let timer: number;
function toast(message: string) {
    notice.value = message;
    clearTimeout(timer);
    timer = window.setTimeout(() => (notice.value = ''), 3400);
}
async function request(payload?: object): Promise<Snapshot> {
    const r = await fetch(payload ? '/apply' : '/project', {
        method: payload ? 'POST' : 'GET',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')!.content,
        },
        body: payload ? JSON.stringify(payload) : undefined,
    });
    const data = await r.json();
    if (! r.ok) throw Error(data.error || data.message || 'Cannot load the local example.');
    return data;
}
async function load() {
    try {
        disk.value = await request();
        const saved = localStorage.getItem(key);
        if (saved) {
            const state = JSON.parse(saved);
            drafts.value = state.drafts;
            index.value = state.index;
            for (const d of drafts.value) reconcile(d, disk.value!);
        } else drafts.value = [createDraft(disk.value)];
        loaded.value = true;
        await nextTick();
        observer.observe(stage.value!);
        fit();
    } catch (e) {
        error.value = String(e);
    }
}
function persist() {
    if (! loaded.value) return;
    try {
        localStorage.setItem(key, JSON.stringify({ drafts: drafts.value, index: index.value }));
        saveFailed = false;
    } catch {
        saveFailed = true;
        toast('Browser storage unavailable. Keep this tab open.');
    }
}
watch([drafts, index], persist, { deep: true });
async function apply(file: FileName, edits: Values) {
    busy.value = true;
    error.value = '';
    const active = draft.value;
    try {
        disk.value = await request({ file, version: active.base.versions[file], edits });
        for (const d of drafts.value) reconcile(d, disk.value, d === active ? Object.keys(edits) : []);
        review.value = false;
        toast('Applied ' + Object.keys(edits).length + ' changes to example/' + file);
    } catch (e) {
        error.value = String(e);
        try {
            disk.value = await request();
            for (const d of drafts.value) reconcile(d, disk.value);
        } catch {
            /* Keep the last known source and all edits. */
        }
    } finally {
        busy.value = false;
    }
}
function discard() {
    drafts.value[index.value] = createDraft(disk.value!);
    error.value = '';
    review.value = false;
}
function explore(copy: boolean) {
    if (drafts.value.length >= 6) {
        toast('Six drafts are open.');
        return;
    }
    drafts.value.push(copy ? JSON.parse(JSON.stringify(draft.value)) : createDraft(disk.value!));
    index.value = drafts.value.length - 1;
    toast(copy ? 'Copied this draft' : 'New draft from disk');
    fit();
}
function switchDraft(i: number) {
    if (i < 0) {
        toast('Saved source is read-only. Select a draft to edit.');
        return;
    }
    index.value = i;
}
function update(k: string, v: string) {
    edit(draft.value, k, v);
}
function reset(k: string) {
    update(k, draft.value.base.fields[k].value);
}
function pick(id: string) {
    selected.value = id;
    if (id && innerWidth >= 900) right.value = true;
}
function toggleRight() {
    right.value = ! right.value;
    if (innerWidth < 900) left.value = false;
}
function mode(name: string) {
    tab.value = name;
    left.value = true;
    if (innerWidth < 900) right.value = false;
    hand.value = false;
}
function toggleCompare() {
    compare.value = ! compare.value;
    fit();
}
function openReview() {
    error.value = '';
    review.value = true;
}
function fit() {
    if (! stage.value) return;
    const w = stage.value.clientWidth,
        h = stage.value.clientHeight;
    const pageW = boards.value.length * 1020 - 60;
    scale.value = Math.min(1.35, (w - Math.min(w * 0.14, 90)) / pageW, (h - 125) / 818);
    scale.value = Math.max(0.08, scale.value);
    tx.value = (w - pageW * scale.value) / 2;
    ty.value = (h - 818 * scale.value) / 2 - 8;
}
function zoom(f: number, x = stage.value!.clientWidth / 2, y = stage.value!.clientHeight / 2) {
    const next = Math.min(4, Math.max(0.06, scale.value * f));
    tx.value = x - ((x - tx.value) * next) / scale.value;
    ty.value = y - ((y - ty.value) * next) / scale.value;
    scale.value = next;
}
function wheel(e: WheelEvent) {
    const rect = stage.value!.getBoundingClientRect();
    zoom(Math.exp(- e.deltaY * (e.ctrlKey ? 0.009 : 0.0016)), e.clientX - rect.left, e.clientY - rect.top);
}
function startPan(e: PointerEvent) {
    if ((e.target as Element).closest('button,.float')) return;
    const root = stage.value!;
    if (! pan.value && e.button !== 1) {
        if (e.target === root) pick('');
        return;
    }
    const x = tx.value,
        y = ty.value;
    root.setPointerCapture(e.pointerId);
    root.onpointermove = (ev) => {
        tx.value = x + ev.clientX - e.clientX;
        ty.value = y + ev.clientY - e.clientY;
    };
    root.onlostpointercapture = () => (root.onpointermove = null);
}
function keydown(e: KeyboardEvent) {
    // Customizable native pickers send key events from the focused option.
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLOptionElement) return;
    if (library.value) {
        if (e.key === 'Escape') library.value = false;
        return;
    }
    if (! loaded.value || busy.value) return;
    if (review.value) {
        if (e.key === 'Escape') review.value = false;
        return;
    }
    if ((e.target as Element).matches('input,textarea')) return;
    if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'z') {
            e.preventDefault();
            travel(draft.value, e.shiftKey ? 1 : - 1);
        }
        return;
    }
    if (e.key === ' ') {
        e.preventDefault();
        space.value = true;
    }
    if (e.key === '1') fit();
    if (e.key === 'h') hand.value = true;
    if (e.key === 'v') hand.value = false;
    if (e.key === 'Escape') {
        pick('');
        hand.value = false;
    }
    if (e.key.startsWith('Arrow') && selected.value) {
        e.preventDefault();
        const k = selected.value + (['ArrowLeft', 'ArrowRight'].includes(e.key) ? '.x' : '.y');
        update(
            k,
            String(
                Number(fields.value[k]) +
                    (e.shiftKey ? 10 : 1) * (['ArrowUp', 'ArrowLeft'].includes(e.key) ? - 1 : 1),
            ),
        );
    }
}
function release() {
    space.value = false;
}
const observer = new ResizeObserver(fit);
onMounted(() => {
    if (innerWidth < 900) left.value = right.value = false;
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', release);
    load();
});
onUnmounted(() => {
    observer.disconnect();
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', release);
    window.removeEventListener('blur', release);
});
</script>
<template>
  <div
    v-if="!loaded"
    class="m-auto flex items-center gap-3 text-ui text-muted"
    role="status"
  >
    <Wordmark
      icon-only
      aria-hidden="true"
      class="text-xl motion-safe:animate-pulse"
    />
    {{ error || $t('openingPenbend') }}
  </div>
  <template v-if="! (!loaded)">
    <aside
      v-if="left"
      class="left"
    >
      <EditorHeader
        :actions="[]"
        @library="library = true"
        @collapse="left = false"
      />
      <section>
        <SegmentedControl>
          <ToolButton
            v-for="t in tabs"
            :key="t"
            :active="tab === t"
            @click="mode(t)"
          >
            {{ t }}
          </ToolButton>
        </SegmentedControl>
        <template v-if="tab === 'Design'">
          <CanvasList
            :index="canvases"
            :disabled="busy || !!canvasError"
            :manage="openCanvas"
            @fit-discover="fit"
          />
          <p
            v-if="canvasError"
            role="alert"
          >
            {{ canvasError }}
          </p>
        </template>
        <template v-if="tab === 'Components'">
          <h4>{{ $t('components') }}</h4>
          <ToolButton
            variant="item"
            @click="pick(cards[0])"
          >
            <ComponentIcon />{{ $t('placeCard') }}<span class="ml-auto muted">{{ cards.length }}</span>
          </ToolButton>
          <p class="muted px-2">
            {{ $t('selectACardAndSwitchToComponentTo') }}
          </p>
          <ToolButton
            v-for="id in cards"
            :key="id"
            variant="item"
            @click="pick(id)"
          >
            <img
              class="thumb"
              :src="'/photos/' + fields[id + '.photo'] + '.svg'"
              alt=""
            >{{
              fields[id + '.title']
            }}
          </ToolButton>
        </template>
        <template v-if="tab === 'Theme'">
          <h4>{{ $t('themeTokens') }}</h4>
          <div class="row muted pl-2">
            {{ $t('exampleThemeCss') }}
          </div>
          <label
            v-for="k in ['--surface', '--ink']"
            :key="k"
            class="row px-2"
          >
            <InputControl
              variant="bare"
              type="color"
              :value="fields['theme.' + k]"
              @change="update('theme.' + k, ($event.target as HTMLInputElement).value)"
            />
            {{ k.slice(2) }} <span class="ml-auto muted">{{ fields['theme.' + k] }}</span>
          </label>
          <label class="prop px-2">{{ $t('cardRadius') }}
            <ControlGroup as="span"><Scan /><InputControl
              variant="bare"
              :aria-label="$t('cardRadius')"
              type="number"
              min="0"
              max="180"
              :value="parseInt(fields['theme.--card-radius'])"
              @change="
                update(
                  'theme.--card-radius',
                  Math.min(
                    180,
                    Math.max(
                      0,
                      Math.round(
                        Number(($event.target as HTMLInputElement).value),
                      ),
                    ),
                  ) + 'px',
                )
              "
            />{{ $t('px') }}</ControlGroup>
          </label>
          <ToolButton
            v-if="Object.keys(draft.edits).some((k) => k.startsWith('theme.'))"
            variant="item"
            @click="
              Object.keys(draft.edits)
                .filter((k) => k.startsWith('theme.'))
                .forEach(reset)
            "
          >
            <RotateCcw />{{ $t('resetTheme') }}
          </ToolButton>
        </template>
      </section>
      <section
        v-if="tab === 'Design'"
        class="layers"
      >
        <h4>{{ $t('layers') }}</h4>
        <ToolButton
          variant="item"
          @click="expanded = !expanded"
        >
          <ChevronDown :class="{ '-rotate-90': !expanded }" /><Scan />{{ $t('discoverDesktop') }}
        </ToolButton>
        <template v-if="expanded">
          <ToolButton
            v-for="id in cards"
            :key="id"
            variant="item"
            class="child"
            :class="{ selected: id === selected }"
            @click="pick(id)"
          >
            <Diamond class="pink" /><span class="truncate">{{ $t('placeCard2') }} {{ fields[id + '.title'] }}</span>
          </ToolButton>
        </template>
      </section>
      <section class="layers">
        <div class="row">
          <h4 class="grow">
            {{ $t('explorations') }}
          </h4>
          <ToolButton
            variant="icon"
            :tooltip="$t('duplicateDraft')"
            :disabled="drafts.length >= 6"
            @click="explore(true)"
          >
            <Copy />
          </ToolButton>
          <ToolButton
            variant="icon"
            :tooltip="$t('newDraftFromDisk')"
            :disabled="drafts.length >= 6"
            @click="explore(false)"
          >
            <Plus />
          </ToolButton>
        </div>
        <ToolButton
          v-for="(d, i) in drafts"
          :key="i"
          :class="['item', { chosen: i === index }]"
          @click="switchDraft(i)"
        >
          <Layers />{{ $t('draft') }} {{ i + 1 }}
          <span class="ml-auto muted">{{
            d.conflicts.length ? 'Conflict' : Object.keys(d.edits).length || ''
          }}</span>
        </ToolButton>
        <ToolButton
          variant="item"
          :active="compare"
          @click="toggleCompare"
        >
          <Columns2 />{{ compare ? 'Focus draft' : 'Compare with source' }}
        </ToolButton>
      </section>
    </aside>
    <Toolbar
      vertical
      :aria-label="$t('drawingTools')"
    >
      <ToolButton
        v-if="!left"
        variant="icon"
        :tooltip="$t('openDesignPanel')"
        @click="mode('Design')"
      >
        <PanelLeft />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('selectV')"
        :active="!pan"
        @click="hand = false"
      >
        <MousePointer2 />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('panHOrSpace')"
        :active="pan"
        @click="hand = true"
      >
        <Hand />
      </ToolButton>
      <hr>
      <a
        href="#playground"
        :title="$t('drawInPlayground')"
        class="rail-link"
      ><Scan /></a>
      <ToolButton
        variant="icon"
        :tooltip="$t('components')"
        @click="mode('Components')"
      >
        <ComponentIcon />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('theme')"
        @click="mode('Theme')"
      >
        <Palette />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('compare')"
        :active="compare"
        @click="toggleCompare"
      >
        <Columns2 />
      </ToolButton>
    </Toolbar>
    <main
      ref="stage"
      :class="{ pan }"
      @pointerdown="startPan"
      @wheel.prevent="wheel"
    >
      <div
        class="world"
        :style="{
          transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')',
          '--z': scale,
        }"
      >
        <CanvasPage
          v-for="(board, i) in boards"
          :key="compare ? i : index"
          :draft="board"
          :title="compare ? (i ? 'Draft ' + i : 'Source') : 'Draft ' + (index + 1)"
          :active="!compare || index === i - 1"
          :selected="selected"
          :zoom="scale"
          :pan="pan"
          @activate="switchDraft(i - 1)"
          @pick="pick"
          @move="batch(draft, $event)"
        />
      </div>
      <Toolbar :aria-label="$t('canvasControls')">
        <ToolButton
          variant="icon"
          :disabled="!draft.past.length"
          :tooltip="$t('undo')"
          @click="travel(draft, -1)"
        >
          <Undo2 />
        </ToolButton>
        <ToolButton
          variant="icon"
          :disabled="!draft.future.length"
          :tooltip="$t('redo')"
          @click="travel(draft, 1)"
        >
          <Redo2 />
        </ToolButton>
        <i />
        <ToolButton
          variant="icon"
          :tooltip="$t('zoomOut')"
          @click="zoom(0.83)"
        >
          <Minus />
        </ToolButton>
        <ToolButton
          :tooltip="$t('fit')"
          class="w-14"
          @click="fit"
        >
          {{ Math.round(scale * 100) }}%
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('zoomIn')"
          @click="zoom(1.2)"
        >
          <Plus />
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('fitAll1')"
          @click="fit"
        >
          <Maximize />
        </ToolButton>
      </Toolbar>
      <div
        v-if="notice"
        class="toast"
      >
        {{ notice }}
      </div>
    </main>
    <InspectorToggle
      v-if="!right"
      @click="toggleRight"
    />
    <aside
      v-if="right"
      class="right"
    >
      <header class="row justify-between">
        <div class="row">
          <GitBranch />{{ $t('local') }} <span class="tag">{{ $t('draft') }} {{ index + 1 }}</span>
        </div>
        <div class="row">
          <ToolButton
            variant="primary"
            @click="openReview"
          >
            {{ $t('review') }} {{ count || '' }}
          </ToolButton>
          <InspectorToggle
            open
            @click="toggleRight"
          />
        </div>
      </header>
      <div
        v-if="draft.conflicts.length"
        class="error p-3"
      >
        {{ $t('sourceChangedReviewBeforeApplying') }}
      </div>
      <Inspector
        :id="selected"
        :count="cards.length"
        :values="fields"
        :edits="draft.edits"
        @edit="update"
        @theme="mode('Theme')"
        @reset="reset"
      />
    </aside>
    <Library
      v-if="library"
      @close="library = false"
    />
    <Review
      v-if="review"
      :draft="draft"
      :busy="busy"
      :error="error"
      @close="review = false"
      @apply="apply"
      @discard="discard"
    />
  </template>
</template>
