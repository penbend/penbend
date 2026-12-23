<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef } from 'vue';

import { errorMessage } from '../../core/utilities';
import { SelectControl } from '../controls';
import { type Asset, fileKey } from '../host';
import { rebuildTemplates } from '../preview/vite';

import type { Layer } from '../../core/model';

// A patch and a source file cannot contain a picture. Show the pictures, offer each file and let the
// person choose the folder of the project for them.
const {
    paths,
    project,
    drafts = [],
} = defineProps<{ paths: string[]; project?: string; drafts?: Layer[] }>();
const emit = defineEmits<{ move: []; moved: [] }>();
const store = inject(fileKey, null)?.images;
const assets = shallowRef<Asset[]>([]);
const moving = ref(false);
const error = ref('');

function nameOf(path: string): string {
    return path.split('/').at(-1)!;
}

function folderOf(path: string): string {
    return path.split('/').slice(0, -1).join('/');
}

const folder = computed(() => folderOf(paths[0] ?? ''));
// The folders with images, and the usual folders for them.
const folders = computed(() => {
    const known = assets.value.flatMap((asset) => (asset.project ? [folderOf(asset.path)] : []));
    const all = [...known, folder.value, 'public', 'public/images', 'src/assets'];

    return [...new Set(all)].filter(Boolean).sort();
});

async function attempt(action: () => Promise<void>): Promise<void> {
    error.value = '';

    try {
        await action();
    } catch (currentError) {
        error.value = errorMessage(currentError);
    }
}

async function move(event: Event): Promise<void> {
    const { value } = event.target as HTMLSelectElement;
    moving.value = true;
    emit('move');
    await attempt(async () => {
        await store!.saveIn(project!, value);
        await rebuildTemplates(project!, drafts);
    });
    moving.value = false;
    emit('moved');
}

onMounted(() => {
    if (store && project) {
        void attempt(async () => {
            assets.value = await store.list(project);
        });
    }
});
</script>

<template>
  <template v-if="store && paths.length">
    <label
      v-if="project"
      class="row gap-2"
    >
      {{ $t('saveIn') }}
      <SelectControl
        variant="bare"
        :value="folder"
        :disabled="moving"
        @change="move"
      >
        <option
          v-for="name in folders"
          :key="name"
          :value="name"
        >
          {{ name }}
        </option>
      </SelectControl>
    </label>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <ul class="image-files">
      <li
        v-for="path in paths"
        :key="path"
      >
        <a
          :href="store.url(nameOf(path))"
          :download="nameOf(path)"
          :aria-label="$t('downloadImage', { name: nameOf(path) })"
        >
          <img
            :src="store.url(nameOf(path))"
            alt=""
          >
          <span>{{ path }}</span>
        </a>
      </li>
    </ul>
  </template>
</template>

<style scoped>
.image-files {
    display: grid;
    gap: 6px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
}
a {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--ink-ui);
    overflow-wrap: anywhere;
}
img {
    flex: none;
    width: 36px;
    height: 36px;
    object-fit: cover;
    border-radius: 5px;
    background: var(--shadow-soft);
}
</style>
