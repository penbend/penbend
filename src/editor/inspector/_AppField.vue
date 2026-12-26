<script setup lang="ts">
import { computed, ref } from 'vue';

import { appOf, appsOf } from '../../core/apps';
import { errorMessage } from '../../core/utilities';
import { SelectControl } from '../controls';
import { appFor, stylesOf } from '../preview/apps';
import { activate, builtPreview } from '../preview/session';
import { localCatalog, renderVite } from '../preview/vite';

import type { Instance } from '../../core/model';

// A shared component can show in each application of its project. A page has only one.
const props = defineProps<{ source: Instance }>();
const emit = defineEmits<{ update: [source: Instance] }>();
const busy = ref(false);
const failure = ref('');
const catalog = computed(() =>
    localCatalog.value?.id === props.source.vite ? localCatalog.value : undefined,
);
const apps = computed(() =>
    catalog.value && ! appOf(catalog.value, props.source.path) ? appsOf(catalog.value) : [],
);

async function choose(event: Event): Promise<void> {
    const { source } = props;
    const project = catalog.value!;
    const app = apps.value.find(
        ({ start }) => start === (event.target as HTMLSelectElement).value,
    )!;
    const next = { ...source, app: app.start, stylesheet: stylesOf(project, app) };
    busy.value = true;
    failure.value = '';

    try {
        if (! builtPreview(next)) {
            const { vite, path, exportName, stylesheet } = next;
            const saved = { vite, path, exportName, stylesheet, app: app.start, values: {} };
            activate(await renderVite(saved));
        }

        // The person can select another layer or edit this one in the meantime.
        if (props.source === source) {
            emit('update', next);
        }
    } catch (error) {
        failure.value = errorMessage(error).slice(0, 200);
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <section
    v-if="catalog && apps.length"
    class="instance"
  >
    <div class="row">
      <label class="prop grow min-w-0">
        <span>{{ $t('shownIn') }}</span>
        <SelectControl
          :disabled="busy"
          :data-tooltip="$t('projectAppHelp')"
          :value="appFor(catalog, source)?.start"
          @change="choose"
        >
          <option
            v-for="{ name, start } in apps"
            :key="start"
            :value="start"
          >
            {{ name }}
          </option>
        </SelectControl>
      </label>
    </div>
    <p
      v-if="failure"
      class="error"
      role="alert"
    >
      {{ failure }}
    </p>
  </section>
</template>
