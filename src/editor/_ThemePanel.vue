<script setup lang="ts">
import { Search } from '@lucide/vue';
import { computed } from 'vue';

import { ControlGroup, InputControl } from '../ui';
import ProjectColors from './preview/ProjectColors.vue';

import type { Page } from '../core/model';

interface Props {
    page: Page;
    projectPage: Page;
}

const props = defineProps<Props>();
const filter = defineModel<string>('filter', { required: true });
const emit = defineEmits<{
    color: [project: string, name: string, value?: string];
    review: [project: string];
    metric: [name: string, event: Event];
    token: [name: string, event: Event];
}>();

const tokenQuery = computed(() => filter.value.toLowerCase().trim());
const visibleMetrics = computed(() =>
    Object.entries(props.page.metrics ?? {}).filter(([name]) => name.includes(tokenQuery.value)),
);

const visibleTokens = computed(() =>
    Object.entries(props.page.tokens).filter(([name, value]) =>
        (name + ' ' + value).toLowerCase().includes(tokenQuery.value),
    ),
);

function changeProjectColor(project: string, name: string, value?: string): void {
    emit('color', project, name, value);
}
</script>

<template>
  <ControlGroup class="browser-search">
    <Search /><InputControl
      v-model="filter"
      variant="bare"
      type="search"
      :aria-label="$t('filterTokens')"
      :placeholder="$t('findAToken')"
    />
  </ControlGroup>
  <ProjectColors
    :filter="filter"
    :page="projectPage"
    @color="changeProjectColor"
    @review="emit('review', $event)"
  />
  <template v-if="visibleMetrics.length">
    <h4>{{ $t('canvasSizes') }}</h4>
    <label
      v-for="[name, value] in visibleMetrics"
      :key="name"
      class="row px-2"
    >
      <span class="truncate grow">{{ name }}</span>
      <InputControl
        style="width: 60px"
        type="number"
        step="any"
        :min="name.startsWith('text-') || name.startsWith('leading-') ? 1 : 0"
        max="9999"
        :aria-label="'Token ' + name"
        :value="value"
        @change="emit('metric', name, $event)"
      />
      <span class="muted">{{ $t('px') }}</span>
    </label>
  </template>
  <h4 v-if="visibleTokens.length">
    {{ $t('canvasTokens') }}
  </h4>
  <label
    v-for="[key, value] in visibleTokens"
    :key="key"
    class="row px-2"
  >
    <InputControl
      variant="bare"
      type="color"
      :value="value"
      @change="emit('token', key, $event)"
    /><span
      class="truncate"
    >{{ key }}</span><span class="muted ml-auto">{{ value }}</span>
  </label>
</template>
