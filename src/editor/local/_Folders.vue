<script setup lang="ts">
import { FolderOpen, Plus, Unlink } from '@lucide/vue';
import { ref } from 'vue';

import { Button, Dialog } from '../controls';
import ConnectForm from './_ConnectForm.vue';
import { type Info, request } from './files';

const props = defineProps<{ info: Info }>();
const emit = defineEmits<{ update: [info: Info]; start: [id: string] }>();
const dialog = ref<InstanceType<typeof Dialog>>();
const replace = ref('');
// Each time that the dialog opens, its form is empty.
const opened = ref(0);
const busy = ref(false);
const failure = ref(props.info.problem ?? '');

function show(id = ''): void {
    replace.value = id;
    opened.value++;
    dialog.value?.showModal();
}

function connected(info: Info): void {
    dialog.value?.close();
    failure.value = '';
    emit('update', info);
}

async function forget(id: string): Promise<void> {
    if (busy.value) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        emit('update', await request<Info>('connect', { forget: id }));
    } catch (error) {
        failure.value = (error as Error).message;
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <section class="mt-10">
    <div class="mb-3 flex items-center justify-between">
      <h2 class="text-body font-semibold">
        {{ $t('localSources') }}
      </h2>
      <Button
        v-if="info.missing"
        variant="secondary"
        :disabled="busy"
        @click="show()"
      >
        <Plus />{{ $t('localConnect') }}
      </Button>
    </div>
    <div class="divide-y divide-divider rounded-xl border border-divider bg-surface">
      <div
        v-for="source in info.projects"
        :key="source.id"
        class="flex flex-wrap items-center gap-4 p-5"
      >
        <FolderOpen class="size-5 text-accent" />
        <div class="min-w-0 flex-1">
          <h3 class="font-semibold">
            {{ source.example ? $t('localExample') : source.name }}
          </h3>
          <p
            class="mt-1 truncate text-muted"
            :title="source.root"
          >
            {{ source.example ? $t('localDemoHelp') : source.root }}
          </p>
          <p
            v-if="!source.example"
            class="mt-1 truncate text-caption text-muted"
          >
            {{ [source.stack, source.css].filter(Boolean).join(' · ') }}
          </p>
        </div>
        <Button
          :variant="source.example ? 'secondary' : 'primary'"
          @click="emit('start', source.id)"
        >
          {{ source.example ? $t('localExplore') : $t('localBrowse') }}
        </Button>
        <Button
          v-if="!source.example && info.missing"
          icon-only
          variant="ghost"
          :aria-label="$t('localForget') + ' ' + source.name"
          :title="$t('localForget')"
          :disabled="busy"
          @click="forget(source.id)"
        >
          <Unlink />
        </Button>
      </div>
      <div
        v-for="item in info.missing"
        :key="item.id"
        class="flex items-center gap-4 p-5"
      >
        <div class="min-w-0 flex-1">
          <h3 class="font-medium">
            {{ item.name }} {{ $t('dot') }} {{ $t('localUnavailable') }}
          </h3>
          <p class="mt-1 truncate text-muted">
            {{ item.root }}
          </p>
        </div>
        <Button
          variant="secondary"
          @click="show(item.id)"
        >
          {{ $t('localRelink') }}
        </Button>
        <Button
          icon-only
          variant="ghost"
          :aria-label="$t('localForget') + ' ' + item.name"
          @click="forget(item.id)"
        >
          <Unlink />
        </Button>
      </div>
    </div>
    <p
      v-if="failure"
      role="alert"
      class="mt-2 text-critical"
    >
      {{ failure }}
    </p>
    <Dialog
      ref="dialog"
      :title="replace ? $t('localRelink') : $t('localConnect')"
    >
      <ConnectForm
        :key="opened"
        :info="info"
        :label="$t('localTrustConnect')"
        :replace="replace"
        @update="connected"
        @start="emit('start', $event)"
      >
        <Button
          variant="ghost"
          @click="dialog?.close()"
        >
          {{ $t('cancel') }}
        </Button>
      </ConnectForm>
    </Dialog>
  </section>
</template>
