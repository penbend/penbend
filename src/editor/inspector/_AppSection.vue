<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { computed, ref } from 'vue';

import { InputControl, TextareaControl, ToolButton } from '../controls';
import { applications, previewFor } from '../preview/session';
import { saveAnswer } from '../preview/vite';

import type { Instance } from '../../core/model';

const props = defineProps<{ layerId: string; source: Instance }>();
const emit = defineEmits<{ update: [source: Instance] }>();
const preview = computed(() => previewFor(props.source));
const application = computed(() => applications.get(props.layerId));
const opened = ref('');
const draft = ref('');
const failure = ref('');
const busy = ref(false);

function move(event: Event): void {
    const input = event.target as HTMLInputElement;
    // Accept an address from the browser, and keep only the part that a page can have.
    const { pathname, search, hash } = URL.parse(input.value.trim(), location.origin) ?? {};
    const address = pathname ? pathname + search + hash : '/';
    input.value = address;
    emit('update', { ...props.source, address: address === '/' ? undefined : address });
}

function toggle(name: string): void {
    const answer = preview.value?.answers?.[name];
    opened.value = opened.value === name ? '' : name;
    draft.value = answer === undefined ? '{\n    \n}' : JSON.stringify(answer, null, 4);
    failure.value = '';
}

async function save(name: string, text?: string): Promise<void> {
    failure.value = '';
    busy.value = true;

    try {
        await saveAnswer(preview.value!, name, text && JSON.parse(text));
        opened.value = '';
    } catch (error) {
        failure.value = (error as Error).message;
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <section
    v-if="preview?.start"
    class="instance"
  >
    <h4>{{ $t('application') }}</h4>
    <div class="row">
      <label class="prop grow min-w-0">
        <span>{{ $t('pageAddress') }}</span>
        <InputControl
          type="text"
          maxlength="500"
          spellcheck="false"
          :aria-description="$t('pageAddressHelp')"
          :data-tooltip="$t('pageAddressHelp')"
          :value="source.address ?? '/'"
          @change="move"
        />
      </label>
    </div>
    <p
      v-if="application?.problem"
      class="notice"
      role="status"
    >
      {{ $t('applicationProblem', { problem: application.problem }) }}
    </p>
    <template v-if="application?.requests.length">
      <h4 class="mt-2">
        {{ $t('sampleData') }}
      </h4>
      <details
        v-for="{ name, answered } in application.requests"
        :key="name"
        class="min-w-0"
        :open="opened === name"
      >
        <summary
          class="row cursor-pointer py-1"
          @click.prevent="toggle(name)"
        >
          <ChevronRight
            aria-hidden="true"
            :size="12"
            class="shrink-0"
            :class="{ 'rotate-90': opened === name }"
          />
          <span
            class="truncate"
            :data-tooltip="name"
          >{{ name }}</span>
          <span class="muted ml-auto shrink-0">{{ $t(answered ? 'sample' : 'noAnswer') }}</span>
        </summary>
        <form
          class="grid gap-2 pb-2"
          @submit.prevent="save(name, draft)"
        >
          <TextareaControl
            v-model="draft"
            spellcheck="false"
            class="font-mono"
            :readonly="!preview.writable"
            :aria-label="$t('answerFor', { name })"
            @keydown.stop
          />
          <p
            v-if="failure"
            class="error"
            role="alert"
          >
            {{ failure }}
          </p>
          <p
            v-if="!preview.writable"
            class="muted"
          >
            {{ $t('sampleReadOnly') }}
          </p>
          <div
            v-if="preview.writable"
            class="row justify-end"
          >
            <ToolButton
              v-if="answered"
              :disabled="busy"
              @click="save(name)"
            >
              {{ $t('removeSample') }}
            </ToolButton>
            <ToolButton
              type="submit"
              variant="primary"
              :disabled="busy"
            >
              {{ $t('saveSample') }}
            </ToolButton>
          </div>
        </form>
      </details>
    </template>
  </section>
</template>
