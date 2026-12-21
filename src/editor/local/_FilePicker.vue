<script setup lang="ts">
import { ArrowUp, File, Folder } from '@lucide/vue';
import { ref } from 'vue';

import { Button, Dialog, TextField } from '../controls';
import { type Entry, request } from './files';

defineProps<{ root: string }>();
const emit = defineEmits<{ open: [path: string]; save: [path: string] }>();
const dialog = ref<InstanceType<typeof Dialog>>();
const folder = ref('');
const name = ref('');
const saving = ref(false);
const items = ref<Entry[]>([]);
const issue = ref('');

function full(part: string): string {
    return [folder.value, part].filter(Boolean).join('/');
}

async function browse(path: string): Promise<void> {
    try {
        items.value = await request<Entry[]>('list', { folder: path });
        folder.value = path;
        issue.value = '';
    } catch (error) {
        issue.value = (error as Error).message;
    }
}

function show(filename?: string): void {
    name.value = filename ?? '';
    saving.value = filename !== undefined;
    dialog.value?.showModal();
    void browse('');
}

function select(item: Entry): Promise<void> | undefined {
    if (item.folder) {
        return browse(full(item.name));
    }

    if (! saving.value) {
        dialog.value?.close();
        emit('open', full(item.name));
    }
}

function submit(): void {
    if (! saving.value || ! name.value.trim()) {
        return;
    }

    emit('save', full(name.value.trim().replace(/\.penbend$/, '') + '.penbend'));
}

defineExpose({
    show,
    close: () => dialog.value?.close(),
    fail: (message: string) => (issue.value = message),
});
</script>
<template>
  <Dialog
    ref="dialog"
    :title="saving ? $t('localSave') : $t('localOpen')"
  >
    <form
      class="grid min-w-0 gap-4"
      @submit.prevent="submit"
    >
      <div class="flex items-center gap-2 text-muted">
        <Button
          :aria-label="$t('localUp')"
          :disabled="!folder"
          icon-only
          variant="secondary"
          @click="browse(folder.split('/').slice(0, -1).join('/'))"
        >
          <ArrowUp />
        </Button>
        <span class="break-all">{{ [root, folder].filter(Boolean).join('/') }}</span>
      </div>
      <div class="flex max-h-[34vh] min-h-24 flex-col overflow-auto rounded-control border border-line p-2">
        <Button
          v-for="item in items"
          :key="item.name"
          variant="ghost"
          align="start"
          :disabled="saving && !item.folder"
          @click="select(item)"
        >
          <Folder v-if="item.folder" /><File v-if="!item.folder" />{{ item.name }}
        </Button>
        <span
          v-if="!items.length"
          class="m-auto text-muted"
        >{{ $t('localNone') }}</span>
      </div>
      <TextField
        v-if="saving"
        v-model="name"
        :label="$t('localName')"
        :hint="$t('localSuffix')"
      />
      <span
        v-if="issue"
        role="alert"
        class="text-critical"
      >{{ issue }}</span>
      <div class="flex justify-end gap-2">
        <Button
          variant="ghost"
          @click="dialog?.close()"
        >
          {{ $t('cancel') }}
        </Button>
        <Button
          v-if="saving"
          type="submit"
          :disabled="!name.trim()"
        >
          {{ $t('localSubmit') }}
        </Button>
      </div>
    </form>
  </Dialog>
</template>
