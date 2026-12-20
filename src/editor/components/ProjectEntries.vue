<script setup lang="ts">
import { Diamond, File, Plus, SquareArrowOutUpRight } from '@lucide/vue';
import { computed, onUnmounted, ref, watch } from 'vue';

import { SelectControl, ToolButton } from '../../ui';
import { activate, keyFor, previews, restoring } from '../preview/session';
import { type Catalog, localCatalog, renderVite } from '../preview/vite';

import type { Instance } from '../../core/model';

const props = defineProps<{
    catalog: Catalog
    filter: string
    placement?: string
    busy: boolean
    focused: boolean
}>();
const emit = defineEmits<{
    place: [source: Instance, e?: PointerEvent]
    insert: [source: Instance, page: boolean]
}>();
const pending = ref('');
const error = ref('');
let closed = false;
onUnmounted(() => {
    closed = true;
});
const section = ref<'components' | 'stories'>('components');
const folder = ref('');
const offset = ref(0);
const files = computed(() => props.catalog.entries.filter((f) => f.type === 'component'));
const story = (path: string) => /\/stories\/|\.stories\.vue$/i.test(path);
const folders = computed(() =>
    [
        ...new Set(
            files.value.map((f) =>
                f.path
                    .split('/')
                    .slice(1, - 1)
                    .filter((s) => s !== 'Stories')
                    .join('/'),
            ),
        ),
    ]
        .filter(Boolean)
        .sort(),
);
const sections = computed(() => {
    const stories = files.value.filter((f) => story(f.path)).length;
    return [
        { key: 'components' as const, label: 'Components', count: files.value.length - stories },
        { key: 'stories' as const, label: 'Stories', count: stories },
    ].filter((s) => s.count);
});
watch([section, folder, () => props.filter], () => {
    offset.value = 0;
});
const limit = 40;
function instance(path: string) {
    return { vite: props.catalog.id, path, exportName: props.catalog.entries.find(e => e.path === path)?.exportName, stylesheet: props.catalog.css, values: {} };
}
const groups = computed(() => {
    const term = props.filter.toLowerCase().trim();
    const matches = props.catalog.entries.filter(
        (f) => f.type !== 'css' && (f.path + ' ' + f.uses.join(' ')).toLowerCase().includes(term),
    );
    const components = matches.filter(
        (f) =>
            f.type === 'component' &&
            (! folder.value || f.path.startsWith(props.catalog.name + '/' + folder.value + '/')),
    );
    const list = components.filter((f) => story(f.path) === (section.value === 'stories'));
    return (['page', 'component'] as const)
        .map((type) => ({
            type,
            files: (type === 'page' ? matches.filter((f) => f.type === 'page') : list).map((f) => {
                const base = f.name.slice(0, - 4);
                return {
                    name:
                        base === 'Page' || base === 'Index'
                            ? f.path.split('/').at(- 2) + ' / ' + base
                            : base,
                    source: instance(f.path),
                };
            }),
        }))
        .filter((group) => group.files.length && (! props.focused || group.type === 'component'));
});
async function add(source: Instance, page: boolean) {
    if (pending.value || props.busy || props.focused) return;
    pending.value = source.path;
    error.value = '';
    const current = () => ! closed && localCatalog.value?.id === source.vite;
    try {
        if (! previews.has(keyFor(source))) {
            const result = await renderVite(source, page);
            if (! current()) return;
            activate(result);
        }
        if (current() && ! props.busy && ! props.focused) emit('insert', source, page);
    } catch (e) {
        if (current()) error.value = String(e).slice(0, 200);
    } finally {
        pending.value = '';
    }
}
</script>
<template>
  <div
    v-if="sections.length > 1 || folders.length > 3"
    class="row project-filters"
  >
    <SelectControl
      v-if="sections.length > 1"
      v-model="section"
      variant="bare"
      :aria-label="$t('librarySection')"
      @change="folder = ''"
    >
      <option
        v-for="s in sections"
        :key="s.key"
        :value="s.key"
      >
        {{ s.label }} {{ $t('dot') }} {{ s.count }}
      </option>
    </SelectControl>
    <SelectControl
      v-if="folders.length > 3"
      v-model="folder"
      variant="bare"
      :aria-label="$t('componentFolder')"
    >
      <option value="">
        {{ $t('allFolders') }}
      </option>
      <option
        v-for="path in folders"
        :key="path"
        :value="path"
      >
        {{ path }}
      </option>
    </SelectControl>
  </div>
  <p
    v-if="error"
    role="alert"
    class="error break-words px-2"
  >
    {{ error }}
  </p>
  <p
    v-if="!groups.length"
    class="muted px-2"
  >
    {{ $t('noMatchingFiles') }}
  </p>
  <template
    v-for="group in groups"
    :key="group.type"
  >
    <div class="row">
      <h4 class="grow">
        {{ group.type === 'page' ? 'Pages' : 'Project components' }}
      </h4>
      <span class="muted mr-2">{{ group.files.length }}</span>
    </div>
    <p
      v-if="group.type === 'component'"
      class="muted px-2 mb-1"
    >
      {{ placement || 'Drag onto a frame or page' }}
    </p>
    <div>
      <div
        v-for="{ name, source } in group.type === 'page'
          ? group.files
          : group.files.slice(offset, offset + limit)"
        :key="source.path"
        class="row project-entry"
      >
        <ToolButton
          v-if="group.type === 'component'"
          variant="item"
          class="component-grip"
          :tooltip="source.path"
          :disabled="busy || !!pending"
          @pointerdown.prevent="emit('place', source, $event)"
          @click="!$event.detail && emit('place', source)"
        >
          <Diamond class="pink" /><span class="truncate">{{ name }}</span><Plus
            v-if="placement"
            class="ml-auto"
          />
        </ToolButton>
        <ToolButton
          v-if="!focused"
          :class="{ item: group.type === 'page' }"
          :tooltip="'Add ' + name + ' to canvas'"
          :aria-label="'Add ' + name + ' to canvas'"
          :disabled="busy || !!pending || restoring.has(keyFor(source))"
          @click="add(source, group.type === 'page')"
        >
          <template v-if="group.type === 'page'">
            <File /><span class="truncate">{{ name }}</span>
          </template>
          <span
            v-if="pending === source.path"
            class="muted ml-auto"
          >{{ $t('building') }}</span>
          <SquareArrowOutUpRight
            v-if="! (pending === source.path)"
            class="ml-auto"
          />
        </ToolButton>
      </div>
    </div>
    <div
      v-if="group.type === 'component' && group.files.length > limit"
      class="row justify-between"
    >
      <ToolButton
        :disabled="!offset"
        @click="offset -= limit"
      >
        {{ $t('previous') }}
      </ToolButton>
      <span class="muted">{{ offset + 1 }}{{ $t('symbol8211') }}{{ Math.min(offset + limit, group.files.length) }} {{ $t('of') }}
        {{ group.files.length }}</span>
      <ToolButton
        :disabled="offset + limit >= group.files.length"
        @click="offset += limit"
      >
        {{ $t('next') }}
      </ToolButton>
    </div>
  </template>
</template>
