<script setup lang="ts">
import { ref, watch } from 'vue';

import { Button, FolderField } from '../controls';
import { chooseFolder, connectFolder, type Info } from './files';

// The label names the button that connects the folder. Other buttons can stand before it.
const props = defineProps<{ info: Info; label: string; replace?: string }>();
const emit = defineEmits<{ update: [info: Info]; start: [id: string] }>();
const path = ref('');
const field = ref<InstanceType<typeof FolderField>>();
const busy = ref(false);
const error = ref('');

watch(path, () => {
    error.value = '';
});

async function connect(): Promise<void> {
    if (busy.value) {
        return;
    }

    // Without a path, the person first chooses the folder in the window of the system.
    if (! path.value.trim()) {
        await field.value?.browse();
    }

    if (! path.value.trim()) {
        return;
    }

    busy.value = true;
    error.value = '';

    try {
        const { next, added } = await connectFolder(props.info, path.value, props.replace);
        emit('update', next);

        // A person who connects a project wants to see it, so open a first design with its pages.
        if (added) {
            emit('start', added.id);
        }
    } catch (currentError) {
        error.value = (currentError as Error).message;
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <form
    class="grid gap-5"
    @submit.prevent="connect"
  >
    <FolderField
      ref="field"
      v-model="path"
      :label="$t('localProjectPath')"
      :placeholder="$t('localPathExample')"
      :hint="$t('localProjectHint')"
      :error="error"
      :choose="chooseFolder"
    />
    <p class="text-muted">
      {{ $t('localTrust') }}
    </p>
    <div class="flex justify-end gap-2">
      <slot />
      <Button
        type="submit"
        :loading="busy"
      >
        {{ label }}
      </Button>
    </div>
  </form>
</template>
