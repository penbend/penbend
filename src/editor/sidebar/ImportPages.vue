<script setup lang="ts">
import { X } from '@lucide/vue';
import { computed, onMounted, reactive, ref, useTemplateRef } from 'vue';

import { type App, appOf, appsOf } from '../../core/apps';
import { pageLabel } from '../../core/pageLabel';
import { Button, DialogSurface, InputControl, SelectControl, ToolButton } from '../controls';
import { chooseApp, currentApp, projectSource } from '../preview/apps';
import { localCatalog } from '../preview/vite';
import PageCard from './_PageCard.vue';

import type { Instance } from '../../core/model';
import type { ImportedPage } from '../canvas/useStorage';

interface Page {
    path: string;
    label: string;
    app?: App;
    source: Instance;
}

const props = defineProps<{ room: number }>();
const emit = defineEmits<{ add: [ImportedPage[]]; close: [] }>();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const query = ref('');
const chosen = reactive(new Set<string>());
const heights = new Map<string, number>();
const apps = computed(() => (localCatalog.value ? appsOf(localCatalog.value) : []));
const app = computed(() => localCatalog.value && currentApp(localCatalog.value));
const pages = computed<Page[]>(() => {
    const catalog = localCatalog.value;

    return (catalog?.entries ?? [])
        .filter(({ type }) => type === 'page')
        .map(({ path, exportName }) => ({
            path,
            label: pageLabel(path),
            app: appOf(catalog!, path),
            source: projectSource(catalog!, path, exportName),
        }))
        .sort((first, second) => first.label.localeCompare(second.label));
});
const appPages = computed(() => pages.value.filter((page) => ! page.app || page.app === app.value));
const shown = computed(() =>
    appPages.value.filter(({ label }) =>
        label.toLowerCase().includes(query.value.trim().toLowerCase()),
    ),
);
const isTooMany = computed(() => Math.max(appPages.value.length, chosen.size) > props.room);
const groups = computed(() => {
    const folders = new Map<string, (Page & { title: string })[]>();

    for (const page of shown.value) {
        const [folder, ...rest] = page.label.split(' / ');
        const name = rest.length ? folder : '';
        const item = { ...page, title: rest.join(' / ') || folder };
        folders.set(name, [...(folders.get(name) ?? []), item]);
    }

    // Pages without a folder come first.
    return Array.from(folders, ([name, items]) => ({ name, items })).sort((first, second) =>
        first.name.localeCompare(second.name),
    );
});

function toggle(path: string): void {
    if (! chosen.delete(path)) {
        chosen.add(path);
    }
}

function isComplete(items: { path: string }[]): boolean {
    return items.every(({ path }) => chosen.has(path));
}

function toggleAll(items: { path: string }[]): void {
    const isRemoval = isComplete(items);

    for (const { path } of items) {
        if (isRemoval) {
            chosen.delete(path);
        } else {
            chosen.add(path);
        }
    }
}

function add(added: Page[]): void {
    emit(
        'add',
        added.map(({ path, label, source }) => ({ label, source, height: heights.get(path) })),
    );
}

function submit(): void {
    add(pages.value.filter(({ path }) => chosen.has(path)));
}

onMounted(() => dialog.value?.showModal());
</script>
<template>
  <DialogSurface
    ref="dialog"
    aria-labelledby="pages-heading"
    class="m-auto h-[min(820px,92dvh)] w-[min(1140px,96vw)] rounded-2xl border border-line bg-surface p-0 text-ui text-ink shadow-2xl backdrop:bg-black/55"
    @keydown.stop
    @close="emit('close')"
  >
    <form
      class="grid h-full grid-rows-[auto_1fr_auto]"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-4 border-b border-divider px-6 py-4">
        <div class="grow">
          <h2
            id="pages-heading"
            class="text-body font-semibold"
          >
            {{ $t('importPages') }}
          </h2>
          <p class="mt-1 text-muted">
            {{ $t('importPagesHelp') }}
          </p>
        </div>
        <div
          v-if="apps.length"
          class="w-36 shrink-0"
        >
          <SelectControl
            :aria-label="$t('projectApp')"
            :value="app?.start"
            @change="chooseApp(localCatalog!, ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="{ name, start } in apps"
              :key="start"
              :value="start"
            >
              {{ name }}
            </option>
          </SelectControl>
        </div>
        <div class="w-56 shrink-0">
          <InputControl
            v-model="query"
            type="search"
            autofocus
            :aria-label="$t('findPage')"
            :placeholder="$t('findPage')"
          />
        </div>
        <ToolButton
          type="button"
          variant="icon"
          :aria-label="$t('close')"
          @click="dialog?.close()"
        >
          <X />
        </ToolButton>
      </header>
      <div
        data-pages
        class="overflow-y-auto px-6 pb-8"
      >
        <p
          v-if="!shown.length"
          class="py-12 text-center text-muted"
        >
          {{ $t('noPages') }}
        </p>
        <section
          v-for="{ name, items } in groups"
          :key="name"
        >
          <div class="flex items-center justify-between pt-6 pb-3">
            <h3 class="font-semibold">
              {{ name || $t('pages') }}
            </h3>
            <ToolButton
              type="button"
              @click="toggleAll(items)"
            >
              {{ $t(isComplete(items) ? 'selectNone' : 'selectAll') }}
            </ToolButton>
          </div>
          <div class="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-5">
            <PageCard
              v-for="{ path, title, source } in items"
              :key="path"
              :label="title"
              :source="source"
              :checked="chosen.has(path)"
              @toggle="toggle(path)"
              @height="heights.set(path, $event)"
            />
          </div>
        </section>
      </div>
      <footer class="flex items-center justify-end gap-3 border-t border-divider px-6 py-4">
        <Button
          variant="secondary"
          :disabled="!appPages.length || appPages.length > room"
          @click="add(appPages)"
        >
          {{ $t('importAll', { count: appPages.length }) }}
        </Button>
        <p
          v-if="isTooMany"
          class="text-muted"
        >
          {{ $t('canvasRoom', { count: room }) }}
        </p>
        <span class="grow" />
        <Button
          variant="secondary"
          @click="dialog?.close()"
        >
          {{ $t('notNow') }}
        </Button>
        <Button
          type="submit"
          :disabled="!chosen.size || chosen.size > room"
        >
          {{ $t('importCount', { count: chosen.size }, chosen.size) }}
        </Button>
      </footer>
    </form>
  </DialogSurface>
</template>
