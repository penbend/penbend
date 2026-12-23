<script setup lang="ts">
import { Diamond, File, Plus, Search } from '@lucide/vue';

import { ControlGroup, InputControl, ToolButton } from '../controls';
import { previews } from '../preview/session';
import { type Catalog, localCatalog } from '../preview/vite';
import ProjectEntries from './ProjectEntries.vue';

import type { Instance } from '../../core/model';
import type { definitionsFor } from '../componentFocus';
import type { useTemplateEditing } from '../useTemplateEditing';

const componentFilter = defineModel<string>({ required: true });
defineProps<{
    browserCatalog?: Catalog;
    draftsOnCanvas: ReturnType<typeof definitionsFor>;
    focused: boolean;
    busy: boolean;
    blocked: boolean;
    placement?: string;
    insertComponent: ReturnType<typeof useTemplateEditing>['insertComponent'];
    insertVue: (source: Instance, isPage: boolean) => void;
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
  <template v-if="!browserCatalog">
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
      @click="insertVue(preview.source, preview.isPage)"
    >
      <component
        :is="preview.isPage ? File : Diamond"
        class="pink"
      />
      <span class="truncate">{{
        preview.source.path.split('/').at(-1)
      }}</span><Plus class="ml-auto" />
    </ToolButton>
  </template>
</template>
