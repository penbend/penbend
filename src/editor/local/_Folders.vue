<script setup lang="ts">
import { FolderOpen, Plus, Unlink } from '@lucide/vue';
import { ref } from 'vue';

import { Button, Dialog, TextField } from '../controls';
import { type Info, request } from './files';

defineProps<{ info: Info }>();
const emit = defineEmits<{ update: [info: Info]; start: [id: string] }>();
const dialog = ref<InstanceType<typeof Dialog>>();
const path = ref('');
const replace = ref('');
const busy = ref(false);
const error = ref('');
const failure = ref('');

function show(id = ''): void {
    replace.value = id;
    path.value = '';
    error.value = '';
    dialog.value?.showModal();
}

async function update(forget?: string): Promise<void> {
    if (busy.value) {
        return;
    }

    busy.value = true;
    failure.value = '';
    error.value = '';

    try {
        const next = await request<Info>(
            'connect',
            forget ? { forget } : { path: path.value.trim(), replace: replace.value },
        );
        emit('update', next);
        dialog.value?.close();
    } catch (currentError) {
        if (forget) {
            failure.value = (currentError as Error).message;
        } else {
            error.value = (currentError as Error).message;
        }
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
            {{ [source.stack, source.css, source.writable ? $t('localWrite') : $t('localRead')].filter(Boolean).join(' · ') }}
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
          @click="update(source.id)"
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
          @click="update(item.id)"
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
      <form
        class="grid gap-5"
        @submit.prevent="update()"
      >
        <TextField
          v-model="path"
          :label="$t('localProjectPath')"
          :placeholder="$t('localPathExample')"
          :error="error"
        />
        <p class="text-muted">
          {{ $t('localTrust') }}
        </p>
        <div class="flex justify-end gap-2">
          <Button
            variant="ghost"
            @click="dialog?.close()"
          >
            {{ $t('cancel') }}
          </Button>
          <Button
            type="submit"
            :loading="busy"
            :disabled="!path.trim()"
          >
            {{ $t('localTrustConnect') }}
          </Button>
        </div>
      </form>
    </Dialog>
  </section>
</template>
