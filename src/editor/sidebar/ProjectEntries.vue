<script setup lang="ts">
import { ChevronDown, ChevronRight, Diamond, Plus } from '@lucide/vue';
import { computed, onUnmounted, reactive, ref, watch } from 'vue';

import { appOf, appsOf } from '../../core/apps';
import { findComponents, groupComponents } from '../../core/componentList';
import { errorMessage } from '../../core/utilities';
import { componentKey } from '../../frameworks/shared/structure';
import { SelectControl, ToolButton } from '../controls';
import { chooseApp, currentApp, projectSource } from '../preview/apps';
import { activate, builtPreview, keyFor, restoring } from '../preview/session';
import { type Catalog, localCatalog, renderVite } from '../preview/vite';
import ProjectStyles from './_ProjectStyles.vue';
import Pager from './Pager.vue';

import type { Instance, Page } from '../../core/model';

const props = defineProps<{
    catalog: Catalog;
    filter: string;
    placement?: string;
    busy: boolean;
    focused: boolean;
}>();
const emit = defineEmits<{
    place: [source: Instance, e?: PointerEvent, frame?: Page, addToCanvas?: () => void];
    insert: [source: Instance];
}>();
const pending = ref('');
const error = ref('');
let closed = false;
onUnmounted(() => {
    closed = true;
});
const chosen = ref<Section>('components');
const folder = ref('');
const offset = ref(0);
const apps = computed(() => appsOf(props.catalog));
const app = computed(() => currentApp(props.catalog));
// The files of the other applications stay out of the list. Shared files belong to each one.
const entries = computed(() =>
    apps.value.length
        ? props.catalog.entries.filter(({ path }) =>
              [undefined, app.value].includes(appOf(props.catalog, path)),
          )
        : props.catalog.entries,
);
const files = computed(() => entries.value.filter((entry) => entry.type === 'component'));

type Section = 'components' | 'pageParts' | 'stories';

function sectionOf(path: string): Section {
    if (/\/stories\/|\.stories\.vue$/i.test(path)) {
        return 'stories';
    }

    return /(^|\/)(pages|views)\//i.test(path) ? 'pageParts' : 'components';
}

const sections = computed(() => {
    const keys = ['components', 'pageParts', 'stories'] as const;

    return keys
        .map((key) => {
            const inSection = files.value.filter(({ path }) => sectionOf(path) === key);

            return {
                key,
                files: inSection,
                count: groupComponents(findComponents(inSection)).length,
            };
        })
        .filter(({ count }) => count);
});
const section = computed(
    () => sections.value.find(({ key }) => key === chosen.value) ?? sections.value[0],
);
const folders = computed(() =>
    [
        ...new Set(
            (section.value?.files ?? []).map((entry) =>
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
watch(app, () => {
    folder.value = '';
});
watch([chosen, folder, app, () => props.filter], () => {
    offset.value = 0;
});
const limit = 40;

const components = computed(() => {
    // A search in the components also finds the pages and their parts.
    const searched =
        props.filter && (section.value?.key ?? 'components') === 'components'
            ? entries.value.filter(
                  ({ type, path }) => type !== 'css' && sectionOf(path) !== 'stories',
              )
            : (section.value?.files ?? []);
    const found = findComponents(
        searched.filter(
            ({ path }) =>
                ! folder.value || path.startsWith(props.catalog.name + '/' + folder.value + '/'),
        ),
        props.filter,
    );

    return props.filter ? found.map((item) => ({ ...item, parts: [] })) : groupComponents(found);
});
const opened = reactive(new Set<string>());
// The parts of an opened component follow it. They do not count for the length of a page.
const rows = computed(() =>
    components.value.slice(offset.value, offset.value + limit).flatMap((item) => {
        const isOpen = opened.has(componentKey(item.file));

        return [
            { ...item, isPart: false, isOpen },
            ...(isOpen ? item.parts : []).map((part) => ({
                ...part,
                parts: [],
                folder: undefined,
                isPart: true,
                isOpen: false,
            })),
        ].map((row) => ({
            ...row,
            source: projectSource(props.catalog, row.file.path, row.file.exportName),
        }));
    }),
);

function toggle(key: string): void {
    if (! opened.delete(key)) {
        opened.add(key);
    }
}

async function add(source: Instance): Promise<void> {
    if (pending.value || props.busy || props.focused) {
        return;
    }

    pending.value = componentKey(source);
    error.value = '';

    function current(): boolean {
        return ! closed && localCatalog.value?.id === source.vite;
    }

    try {
        if (! builtPreview(source)) {
            const result = await renderVite(source);

            if (! current()) {
                return;
            }

            activate(result);
        }

        if (current() && ! props.busy && ! props.focused) {
            emit('insert', source);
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
    const addToCanvas = props.placement || props.focused ? undefined : () => void add(source);
    emit('place', source, event, undefined, addToCanvas);
}
</script>
<template>
  <div
    v-if="app"
    class="row project-filters"
  >
    <SelectControl
      variant="bare"
      :aria-label="$t('projectApp')"
      :value="app.start"
      @change="chooseApp(catalog, ($event.target as HTMLSelectElement).value)"
    >
      <option
        v-for="{ name, start } in apps"
        :key="start"
        :value="start"
      >
        {{ name }}
      </option>
    </SelectControl>
  </div>
  <ProjectStyles
    :catalog="catalog"
    :app="app"
  />
  <div
    v-if="sections.length > 1 || folders.length > 3"
    class="row project-filters"
  >
    <SelectControl
      v-if="sections.length > 1"
      v-model="chosen"
      variant="bare"
      :aria-label="$t('librarySection')"
      @change="folder = ''"
    >
      <option
        v-for="s in sections"
        :key="s.key"
        :value="s.key"
      >
        {{ $t(s.key) }} {{ $t('dot') }} {{ s.count }}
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
    v-if="!components.length"
    class="muted px-2"
  >
    {{ $t('noMatchingFiles') }}
  </p>
  <template v-if="components.length">
    <div class="row">
      <h4 class="grow">
        {{ $t('projectComponents') }}
      </h4>
      <span class="muted mr-2">{{ components.length }}</span>
    </div>
    <p class="muted px-2 mb-1">
      {{ placement || $t(focused ? 'dragComponentOntoPage' : 'clickOrDragComponent') }}
    </p>
    <div>
      <div
        v-for="{ label, folder: where, file, source, parts, isPart, isOpen } in rows"
        :key="componentKey(source)"
        class="row project-entry"
        :class="{ 'pl-5': isPart }"
      >
        <ToolButton
          variant="item"
          class="component-grip"
          :tooltip="source.path"
          :disabled="busy || !!pending"
          @pointerdown.prevent="place(source, $event)"
          @click="!$event.detail && place(source)"
        >
          <Diamond class="pink" /><span class="truncate">{{ label }}</span><span
            v-if="where"
            class="muted truncate"
          >{{ where }}</span><Plus
            v-if="placement"
            class="ml-auto"
          />
        </ToolButton>
        <ToolButton
          v-if="parts.length"
          :aria-expanded="isOpen"
          :aria-label="$t('partsOf', { name: label })"
          :tooltip="$t('partsOf', { name: label })"
          @click="toggle(componentKey(file))"
        >
          <span class="muted">{{ parts.length }}</span>
          <component :is="isOpen ? ChevronDown : ChevronRight" />
        </ToolButton>
        <ToolButton
          v-if="!focused"
          :tooltip="$t('addNameToCanvas', { name: label })"
          :aria-label="$t('addNameToCanvas', { name: label })"
          :disabled="busy || !!pending || restoring.has(keyFor(source))"
          @click="add(source)"
        >
          <span
            v-if="pending === componentKey(source)"
            class="muted ml-auto"
          >{{ $t('building') }}</span>
          <Plus
            v-if="! (pending === componentKey(source))"
            class="ml-auto"
          />
        </ToolButton>
      </div>
    </div>
    <Pager
      v-model="offset"
      :limit="limit"
      :total="components.length"
    />
  </template>
</template>
