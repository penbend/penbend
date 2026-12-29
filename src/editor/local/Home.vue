<script setup lang="ts">
import { ArrowUpRight, File, FilePlus2, FolderOpen, History, Laptop } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';

import { Button, Splash, useFormat, Wordmark } from '../controls';
import About from './_About.vue';
import Folders from './_Folders.vue';
import Welcome from './_Welcome.vue';
import { type Entry, type Info, records, request } from './files';

const props = defineProps<{ info: Info; error: string }>();
const emit = defineEmits<{
    update: [info: Info];
    start: [id: string];
    create: [];
    browse: [];
    open: [path: string];
    recover: [key: string];
}>();
const data = records(props.info.root);
const drafts = data
    .drafts()
    .map((key) => ({ key, path: JSON.parse(localStorage.getItem(key)!).path }));
const format = useFormat();
const entries = ref<Entry[]>([]);
const designs = computed(() =>
    entries.value
        .filter((entry) => ! entry.folder)
        .sort((first, second) => (second.changed ?? 0) - (first.changed ?? 0)),
);

const isListed = ref(false);
// A host that cannot connect a folder does not give a list of missing folders.
const isNew = computed(
    () =>
        props.info.missing?.length === 0 &&
        props.info.projects.every((project) => project.example) &&
        ! entries.value.length &&
        ! drafts.length,
);

// An agent or another person can add a design to the folder while this page is open.
async function refresh(): Promise<void> {
    entries.value = await request<Entry[]>('list').catch(() => entries.value);
    isListed.value = true;
}

void refresh();
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
onBeforeUnmount(() => {
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
});
</script>
<template>
  <!-- Until the list of designs is there, nobody knows if this person is new. -->
  <Splash v-if="isNew && !isListed" />
  <Welcome
    v-if="isNew && isListed"
    :info="info"
    @update="emit('update', $event)"
    @start="emit('start', $event)"
    @create="emit('create')"
  />
  <main
    v-if="!isNew"
    class="h-full w-full overflow-y-auto bg-canvas text-ui text-ink"
  >
    <div class="mx-auto max-w-[920px] px-8 py-8">
      <header class="flex items-center justify-between border-b border-divider pb-6">
        <Wordmark class="text-[22px]" />
        <Button
          v-if="info.cloud"
          :href="info.cloud"
          variant="secondary"
        >
          {{ $t('localCloud') }} <ArrowUpRight />
        </Button>
        <span
          v-if="!info.cloud"
          class="flex items-center gap-2 text-muted"
        >
          <Laptop class="size-5" />{{ $t('localDevice') }}
        </span>
      </header>
      <div class="my-12 flex flex-wrap items-center justify-between gap-5">
        <div>
          <h1 class="text-display">
            {{ $t('localFiles') }}
          </h1>
          <p class="mt-2 break-all text-muted">
            {{ info.root }}
          </p>
        </div>
        <div class="flex gap-3">
          <Button
            variant="secondary"
            @click="emit('browse')"
          >
            <FolderOpen />{{ $t('localOpen') }}
          </Button>
          <Button @click="emit('create')">
            <FilePlus2 />{{ $t('localNew') }}
          </Button>
        </div>
      </div>
      <p
        v-if="error"
        role="alert"
        class="mb-5 text-critical"
      >
        {{ error }}
      </p>
      <div
        v-if="drafts.length"
        class="mb-8 grid gap-2 rounded-xl bg-surface p-5"
      >
        <h2 class="mb-2 font-semibold">
          {{ $t('localRecover') }}
        </h2>
        <Button
          v-for="draft in drafts"
          :key="draft.key"
          align="start"
          variant="secondary"
          @click="emit('recover', draft.key)"
        >
          <History />{{ draft.path || $t('localUntitled') }}
        </Button>
      </div>
      <h2
        v-if="designs.length"
        class="mb-3 text-body font-semibold"
      >
        {{ $t('localDesigns') }}
      </h2>
      <div
        v-if="designs.length"
        class="grid divide-y divide-divider rounded-xl border border-divider bg-surface"
      >
        <Button
          v-for="item in designs"
          :key="item.name"
          class="min-h-16"
          align="start"
          variant="ghost"
          @click="emit('open', item.name)"
        >
          <File class="text-accent" /><span class="text-ink">{{ item.name }}</span>
          <span class="text-caption">{{ format.date(new Date(item.changed ?? 0), { dateStyle: 'medium', timeStyle: 'short' }) }}</span>
        </Button>
      </div>
      <Folders
        :info="info"
        @update="emit('update', $event)"
        @start="emit('start', $event)"
      />
      <About
        class="mt-10"
        :info="info"
        :error="error"
      />
    </div>
  </main>
</template>
