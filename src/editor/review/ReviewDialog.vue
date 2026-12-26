<script setup lang="ts">
import { X } from '@lucide/vue';
import { computed, ref } from 'vue';

import { errorMessage } from '../../core/utilities';
import { DialogSurface, ToolButton } from '../controls';

const props = defineProps<{
    recovery?: boolean;
    readOnly?: boolean;
    blocked?: boolean;
    title: string;
    path: string;
    count: number;
    submit: () => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const file = computed(() => props.path.split('/').at(-1));
const busy = ref(false);
const failure = ref('');

async function apply(): Promise<void> {
    if (props.blocked || ! props.count || busy.value) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        await props.submit();
    } catch (error) {
        failure.value = errorMessage(error);
    } finally {
        busy.value = false;
    }
}

function close(): void {
    if (! busy.value) {
        emit('close');
    }
}
</script>
<template>
  <DialogSurface
    modal
    class="review"
    aria-labelledby="review-title"
    @cancel.prevent="close"
  >
    <div class="row">
      <h2
        id="review-title"
        class="grow"
      >
        {{ title }}
      </h2>
      <ToolButton
        :aria-label="$t('closeReview')"
        :disabled="busy"
        @click="close"
      >
        <X />
      </ToolButton>
    </div>
    <p class="muted my-2 break-all">
      {{ path }}
    </p>
    <slot :busy="busy" />
    <p
      v-if="!recovery && !readOnly"
      class="muted my-3"
    >
      {{ $t('applyingWritesThisFileOnDiskAndResets') }}
    </p>
    <p
      v-if="failure"
      class="error my-3 break-words"
      role="alert"
    >
      {{ failure }}
    </p>
    <div class="row justify-end">
      <ToolButton
        :disabled="busy"
        @click="close"
      >
        {{ recovery || readOnly ? 'Close' : 'Cancel' }}
      </ToolButton>
      <ToolButton
        v-if="!recovery && !readOnly"
        variant="primary"
        :disabled="blocked || busy || !count"
        @click="apply"
      >
        {{
          busy
            ? 'Building and applying…'
            : 'Apply ' + count + ' ' + (count === 1 ? 'change' : 'changes') + ' to ' + file
        }}
      </ToolButton>
    </div>
  </DialogSurface>
</template>
<style scoped>
dialog {
    margin: auto;
    color: inherit;
}
dialog::backdrop {
    background: var(--modal-shade);
}
</style>
