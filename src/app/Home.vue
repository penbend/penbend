<script setup lang="ts">
import { ArrowUpRight, File, FilePlus2, FolderOpen, History, Laptop } from '@lucide/vue';

import { Button, Wordmark } from '../ui';
import { useFormat } from '../ui/composables/useFormat';
import { type Info, records } from './files';
import Folders from './Folders.vue';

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
const recent = data.list();
const drafts = data
    .drafts()
    .map((key) => ({ key, path: JSON.parse(localStorage.getItem(key)!).path }));
const format = useFormat();
</script>
<template>
  <main class="h-full w-full overflow-y-auto bg-canvas text-ui text-ink">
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
        v-if="recent.length"
        class="mb-3 text-body font-semibold"
      >
        {{ $t('localRecent') }}
      </h2>
      <div
        v-if="recent.length"
        class="grid divide-y divide-divider rounded-xl border border-divider bg-surface"
      >
        <Button
          v-for="item in recent"
          :key="item.path"
          class="min-h-16"
          align="start"
          variant="ghost"
          @click="emit('open', item.path)"
        >
          <File class="text-accent" /><span class="text-ink">{{ item.path }}</span>
          <span class="text-caption">{{ format.date(new Date(item.time), { dateStyle: 'medium' }) }}</span>
        </Button>
      </div>
      <Folders
        :info="info"
        @update="emit('update', $event)"
        @start="emit('start', $event)"
      />
    </div>
  </main>
</template>
