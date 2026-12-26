<script setup lang="ts">
import { ImagePlus, Search } from '@lucide/vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { imageTitle } from '../../core/images';
import { ControlGroup, InputControl, ToolButton } from '../controls';
import { localCatalog } from '../preview/vite';
import Pager from '../sidebar/Pager.vue';

import type { Asset } from '../host';
import type { Images } from '../useImages';

// The images of the project and of the designs, for the sidebar and for the image dialog.
const { images, drag } = defineProps<{
    images: Images;
    // A pointer can move an image to its place.
    drag?: boolean;
    disabled?: boolean;
}>();
const emit = defineEmits<{ pick: [asset: Asset, event?: PointerEvent]; computer: [] }>();
const { t } = useI18n();
const { library, load } = images;
const filter = ref('');
const offset = ref(0);
const limit = 40;

function rank({ project, address }: Asset): number {
    if (address) {
        return 1;
    }

    return project ? 2 : 0;
}

function folderOf({ path, project, address }: Asset): string {
    if (address) {
        return t('webImages');
    }

    return project ? path.split('/').slice(0, -1).join('/') || './' : t('designImages');
}

// A project can have hundreds of images, so the images that a person added come first.
const sorted = computed(() =>
    [...(library.value ?? [])].sort((first, second) => rank(first) - rank(second)),
);
const matches = computed(() => {
    const term = filter.value.toLowerCase().trim();

    return sorted.value.filter((asset) =>
        [folderOf(asset), asset.path, asset.address].join(' ').toLowerCase().includes(term),
    );
});
const groups = computed(() => {
    const groups = new Map<string, Asset[]>();

    for (const asset of matches.value.slice(offset.value, offset.value + limit)) {
        const name = folderOf(asset);
        groups.set(name, [...(groups.get(name) ?? []), asset]);
    }

    return groups;
});
watch(filter, () => {
    offset.value = 0;
});

function refresh(): void {
    void load();
}

// Another program can change the images while this window has no focus. The catalog is new after
// each change in the project.
onMounted(() => window.addEventListener('focus', refresh));
onUnmounted(() => window.removeEventListener('focus', refresh));
watch(localCatalog, refresh, { immediate: true });
</script>

<template>
  <div class="row gap-1.5">
    <ControlGroup class="browser-search grow">
      <Search /><InputControl
        v-model="filter"
        variant="bare"
        type="search"
        :aria-label="$t('findImage')"
        :placeholder="$t('findImage')"
      />
    </ControlGroup>
    <ToolButton
      :variant="drag ? 'icon' : undefined"
      :tooltip="$t('fromComputer')"
      :disabled="disabled"
      @click="emit('computer')"
    >
      <ImagePlus /><template v-if="!drag">
        {{ $t('fromComputer') }}
      </template>
    </ToolButton>
  </div>
  <p
    v-if="library && !matches.length"
    class="muted px-2"
  >
    {{ library.length ? $t('noMatchingImages') : $t('noImages') }}
  </p>
  <template
    v-for="[name, assets] in groups"
    :key="name"
  >
    <h4>
      <span class="block truncate">{{ name }}</span>
    </h4>
    <div class="assets">
      <ToolButton
        v-for="asset in assets"
        :key="asset.url"
        class="asset"
        :class="{ 'component-grip': drag }"
        :tooltip="asset.address ?? asset.path"
        :disabled="disabled"
        @pointerdown.prevent="drag && emit('pick', asset, $event)"
        @click="(!drag || !$event.detail) && emit('pick', asset)"
      >
        <img
          :src="asset.url"
          alt=""
          loading="lazy"
          draggable="false"
        >
        <span class="truncate">{{ imageTitle(asset.path) }}</span>
      </ToolButton>
    </div>
  </template>
  <Pager
    v-model="offset"
    :limit="limit"
    :total="matches.length"
  />
</template>

<style scoped>
.assets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    gap: 6px;
    padding: 0 7px 6px;
}
.asset {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    height: auto;
    padding: 4px;
    text-align: left;
}
.asset img {
    width: 100%;
    height: 66px;
    object-fit: contain;
    border-radius: 4px;
    background: var(--surface);
}
</style>
