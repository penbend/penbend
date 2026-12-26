<script setup lang="ts">
import { computed, ref } from 'vue';

import { errorMessage } from '../../core/utilities';
import { SelectControl } from '../controls';
import { chooseStyles, foundStyles, stylesOf } from '../preview/apps';
import { type Catalog, refreshApp } from '../preview/vite';

import type { App } from '../../core/apps';

// Never show a project without its styles and say nothing about it.
const props = defineProps<{ catalog: Catalog; app?: App }>();
const failure = ref('');
const sheets = computed(() =>
    props.catalog.entries
        .filter((entry) => entry.type === 'css')
        .map((entry) => entry.path.slice(props.catalog.name.length + 1)),
);

async function choose(event: Event): Promise<void> {
    const { catalog, app } = props;
    chooseStyles(catalog, (event.target as HTMLSelectElement).value);
    failure.value = '';

    try {
        await refreshApp(catalog, app);
    } catch (error) {
        failure.value = errorMessage(error).slice(0, 200);
    }
}
</script>
<template>
  <div
    v-if="sheets.length && !foundStyles(catalog, app)"
    class="grid gap-1 px-2 pb-2"
  >
    <p
      v-if="!stylesOf(catalog, app)"
      class="notice"
      role="status"
    >
      {{ $t('noStylesFound') }}
    </p>
    <SelectControl
      :aria-label="$t('chooseStyles')"
      :value="stylesOf(catalog, app) ?? ''"
      @change="choose"
    >
      <option
        disabled
        value=""
      >
        {{ $t('chooseStyles') }}
      </option>
      <option
        v-for="path in sheets"
        :key="path"
        :value="path"
      >
        {{ path }}
      </option>
    </SelectControl>
    <p
      v-if="failure"
      class="error"
      role="alert"
    >
      {{ failure }}
    </p>
  </div>
</template>
