<script setup lang="ts">
import { Diamond, Plus, Search } from '@lucide/vue';

import { ControlGroup, InputControl, Skeleton, ToolButton } from '../controls';
import { previews } from '../preview/session';
import { type Catalog, localCatalog } from '../preview/vite';
import ProjectEntries from './ProjectEntries.vue';

import type { Instance } from '../../core/model';
import type { definitionsFor } from '../componentFocus';
import type { useTemplateEditing } from '../useTemplateEditing';

const componentFilter = defineModel<string>({ required: true });
defineProps<{
    browserCatalog?: Catalog;
    // The list of the project files is on its way.
    reading: boolean;
    draftsOnCanvas: ReturnType<typeof definitionsFor>;
    focused: boolean;
    busy: boolean;
    blocked: boolean;
    placement?: string;
    insertComponent: ReturnType<typeof useTemplateEditing>['insertComponent'];
    insertVue: (source: Instance) => void;
}>();
const emit = defineEmits<{ library: [] }>();
</script>

<template>
  <ControlGroup
    v-if="browserCatalog"
    class="browser-search"
  >
    <Search /><InputControl
      v-model="componentFilter"
      variant="bare"
      type="search"
      :aria-label="$t('findAComponentOrPage')"
      :placeholder="$t('findAComponentOrPage')"
    />
  </ControlGroup>
  <template v-if="draftsOnCanvas.length && !focused && !componentFilter">
    <h4>{{ $t('draftComponents') }}</h4>
    <ToolButton
      v-for="d in draftsOnCanvas"
      :key="d.project + d.path"
      variant="item"
      class="component-grip"
      :aria-label="$t('insertNameDraft', { name: d.path.split('/').at(-1)?.slice(0, -4) })"
      :disabled="busy || localCatalog?.id !== d.project"
      @pointerdown.prevent="
        insertComponent(
          {
            vite: d.project,
            path: localCatalog!.name + '/' + d.path,
            values: {},
          },
          $event,
          d.frame,
        )
      "
      @click="
        !$event.detail &&
          insertComponent(
            {
              vite: d.project,
              path: localCatalog!.name + '/' + d.path,
              values: {},
            },
            undefined,
            d.frame,
          )
      "
    >
      <Diamond class="pink" />{{ d.path.split('/').at(-1)?.slice(0, -4)
      }}<Plus class="ml-auto" />
    </ToolButton>
  </template>
  <div
    v-if="!browserCatalog && reading"
    class="grid gap-3 p-2"
  >
    <p
      class="muted"
      role="status"
    >
      {{ $t('readingYourProject') }}
    </p>
    <Skeleton
      v-for="width in ['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5', 'w-2/5']"
      :key="width"
      class="h-4"
      :class="width"
    />
  </div>
  <template v-if="!browserCatalog && !reading">
    <h4>{{ $t('components') }}</h4>
    <ToolButton
      variant="item"
      @click="emit('library')"
    >
      <Diamond class="pink" />{{ $t('insertFromVueProject') }}
    </ToolButton>
  </template>
  <ProjectEntries
    v-if="browserCatalog"
    :key="browserCatalog.id"
    :catalog="browserCatalog"
    :filter="componentFilter"
    :placement="placement"
    :busy="blocked"
    :focused="focused"
    @place="insertComponent"
    @insert="insertVue"
  />
  <template v-if="previews.size && !componentFilter">
    <h4>{{ $t('activePreviews') }}</h4>
    <ToolButton
      v-for="[key, preview] in previews"
      :key="key"
      variant="item"
      :tooltip="preview.source.path"
      draggable="true"
      @dragstart="
        $event.dataTransfer?.setData('application/x-penbend-component', key)
      "
      @click="insertVue(preview.source)"
    >
      <Diamond class="pink" />
      <span class="truncate">{{
        preview.source.path.split('/').at(-1)
      }}</span><Plus class="ml-auto" />
    </ToolButton>
  </template>
</template>
