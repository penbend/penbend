<script setup lang="ts">
import { Diamond, Plus } from '@lucide/vue';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { appOf, appsOf } from '../../core/apps';
import { findComponents } from '../../core/componentList';
import { errorMessage } from '../../core/utilities';
import { SelectControl, ToolButton } from '../controls';
import { chooseApp, currentApp, projectSource } from '../preview/apps';
import { activate, builtPreview, keyFor, restoring } from '../preview/session';
import { type Catalog, localCatalog, renderVite } from '../preview/vite';
import ProjectStyles from './_ProjectStyles.vue';
import Pager from './Pager.vue';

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
    insert: [source: Instance];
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
watch(app, () => {
    folder.value = '';
});
watch([section, folder, app, () => props.filter], () => {
    offset.value = 0;
});
const limit = 40;

const components = computed(() =>
    findComponents(
        files.value.filter(
            ({ path }) =>
                (! folder.value || path.startsWith(props.catalog.name + '/' + folder.value + '/')) &&
                story(path) === (section.value === 'stories'),
        ),
        props.filter,
    ).map(({ file, label, folder: place }) => ({
        label,
        place,
        source: projectSource(props.catalog, file.path, file.exportName),
    })),
);

async function add(source: Instance): Promise<void> {
    if (pending.value || props.busy || props.focused) {
        return;
    }

    pending.value = source.path;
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
        v-for="{ label, place: where, source } in components.slice(offset, offset + limit)"
        :key="source.path"
        class="row project-entry"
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
          v-if="!focused"
          :tooltip="$t('addNameToCanvas', { name: label })"
          :aria-label="$t('addNameToCanvas', { name: label })"
          :disabled="busy || !!pending || restoring.has(keyFor(source))"
          @click="add(source)"
        >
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
    <Pager
      v-model="offset"
      :limit="limit"
      :total="components.length"
    />
  </template>
</template>
