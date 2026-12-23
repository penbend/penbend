<script setup lang="ts">
import { Diamond, File, Plus } from '@lucide/vue';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { errorMessage } from '../../core/utilities';
import { SelectControl, ToolButton } from '../controls';
import { activate, keyFor, previews, restoring } from '../preview/session';
import { type Catalog, localCatalog, renderVite } from '../preview/vite';

import type { Instance, Page } from '../../core/model';

const { t } = useI18n();
const props = defineProps<{
    catalog: Catalog;
    filter: string;
    placement?: string;
    busy: boolean;
    focused: boolean;
}>();
const emit = defineEmits<{
    place: [source: Instance, e?: PointerEvent, frame?: Page, addToCanvas?: () => void];
    insert: [source: Instance, page: boolean];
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
const files = computed(() => props.catalog.entries.filter((entry) => entry.type === 'component'));

function story(path: string): boolean {
    return /\/stories\/|\.stories\.vue$/i.test(path);
}

const folders = computed(() =>
    [
        ...new Set(
            files.value.map((entry) =>
                entry.path
                    .split('/')
                    .slice(1, -1)
                    .filter((segment) => segment !== 'Stories')
                    .join('/'),
            ),
        ),
    ]
        .filter(Boolean)
        .sort(),
);
const sections = computed(() => {
    const stories = files.value.filter((entry) => story(entry.path)).length;

    return [
        { key: 'components' as const, label: t('components'), count: files.value.length - stories },
        { key: 'stories' as const, label: t('stories'), count: stories },
    ].filter((field) => field.count);
});
watch([section, folder, () => props.filter], () => {
    offset.value = 0;
});
const limit = 40;

function instance(path: string): Instance {
    return {
        vite: props.catalog.id,
        path,
        exportName: props.catalog.entries.find((entry) => entry.path === path)?.exportName,
        stylesheet: props.catalog.css,
        values: {},
    };
}

const groups = computed(() => {
    const term = props.filter.toLowerCase().trim();
    const matches = props.catalog.entries.filter(
        (entry) =>
            entry.type !== 'css' &&
            (entry.path + ' ' + entry.uses.join(' ')).toLowerCase().includes(term),
    );
    const components = matches.filter(
        (entry) =>
            entry.type === 'component' &&
            (! folder.value || entry.path.startsWith(props.catalog.name + '/' + folder.value + '/')),
    );
    const list = components.filter((entry) => story(entry.path) === (section.value === 'stories'));

    return (['page', 'component'] as const)
        .map((type) => ({
            type,
            files: (type === 'page' ? matches.filter((entry) => entry.type === 'page') : list).map(
                (entry) => {
                    const base = entry.name.slice(0, -4);

                    return {
                        name:
                            base === 'Page' || base === 'Index'
                                ? entry.path.split('/').at(-2) + ' / ' + base
                                : base,
                        source: instance(entry.path),
                    };
                },
            ),
        }))
        .filter((group) => group.files.length && (! props.focused || group.type === 'component'));
});

async function add(source: Instance, page: boolean): Promise<void> {
    if (pending.value || props.busy || props.focused) {
        return;
    }

    pending.value = source.path;
    error.value = '';

    function current(): boolean {
        return ! closed && localCatalog.value?.id === source.vite;
    }

    try {
        if (! previews.has(keyFor(source))) {
            const result = await renderVite(source, page);

            if (! current()) {
                return;
            }

            activate(result);
        }

        if (current() && ! props.busy && ! props.focused) {
            emit('insert', source, page);
        }
    } catch (currentError) {
        if (current()) {
            error.value = errorMessage(currentError).slice(0, 200);
        }
    } finally {
        pending.value = '';
    }
}

function place(source: Instance, event?: PointerEvent): void {
    const addToCanvas =
        props.placement || props.focused ? undefined : () => void add(source, false);
    emit('place', source, event, undefined, addToCanvas);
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
      {{ placement || $t(focused ? 'dragComponentOntoPage' : 'clickOrDragComponent') }}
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
          @pointerdown.prevent="place(source, $event)"
          @click="!$event.detail && place(source)"
        >
          <Diamond class="pink" /><span class="truncate">{{ name }}</span><Plus
            v-if="placement"
            class="ml-auto"
          />
        </ToolButton>
        <ToolButton
          v-if="!focused"
          :class="{ item: group.type === 'page' }"
          :tooltip="$t('addNameToCanvas', { name: name })"
          :aria-label="$t('addNameToCanvas', { name: name })"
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
          <Plus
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
