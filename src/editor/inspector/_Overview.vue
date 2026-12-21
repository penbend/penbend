<script setup lang="ts">
import { FolderOpen } from '@lucide/vue';

import { type Kind, names } from '../../core/model';
import { shortcut, ToolButton } from '../controls';
import { localCatalog } from '../preview/vite';
import { icons, options, shortcuts } from '../toolbar/tools';

interface Props {
    layerCount: number;
}

defineProps<Props>();

const emit = defineEmits<{ insert: [kind: Kind] }>();
</script>

<template>
  <section>
    <div class="row justify-between">
      <h4>{{ $t('canvas2') }}</h4>
      <span class="muted">{{ layerCount }} {{ layerCount === 1 ? 'layer' : 'layers' }}</span>
    </div>
    <div
      v-if="localCatalog"
      class="row"
    >
      <FolderOpen /><span class="truncate">{{ localCatalog.name }}</span><span class="muted ml-auto">{{
        localCatalog.writable ? 'Local Vite' : 'Read only'
      }}</span>
    </div>
  </section>
  <section
    v-if="layerCount"
    class="tool-guide"
  >
    <h4>{{ $t('insert') }}</h4>
    <ToolButton
      v-for="kind in options"
      :key="kind"
      variant="item"
      @click="emit('insert', kind)"
    >
      <component :is="icons[kind]" />{{ names[kind]
      }}<kbd class="ml-auto">{{ shortcuts[kind] }}</kbd>
    </ToolButton>
  </section>
  <section>
    <details>
      <summary class="cursor-pointer font-medium">
        {{ $t('shortcuts') }}
      </summary>
      <div
        v-for="(key, name) in {
          Pan: 'Space',
          Select: 'V',
          'Select multiple': 'Shift + click',
          'Measure gaps': 'Option / Alt',
          'Ignore snapping': '⌘ / Ctrl',
          Commands: shortcut('⌘K'),
          Group: shortcut('⌘G'),
          'Frame selection': shortcut('⇧F'),
          'Wrap in flex': shortcut('⇧A'),
          'Rename layer': 'F2',
          Duplicate: '⌘ D',
          'Next / previous sibling': shortcut('Tab / ⇧Tab'),
          'Fit all': '1',
        }"
        :key="key"
        class="row justify-between muted"
      >
        {{ name }}<kbd>{{ key }}</kbd>
      </div>
    </details>
  </section>
</template>
