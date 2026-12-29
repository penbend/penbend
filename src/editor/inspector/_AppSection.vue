<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { computed, ref } from 'vue';

import { TextareaControl, ToolButton } from '../controls';
import { applications, componentHeights, previewFor } from '../preview/session';
import { saveAnswer } from '../preview/vite';

import type { Instance } from '../../core/model';

const props = defineProps<{ layerId: string; source: Instance }>();
const preview = computed(() => previewFor(props.source));
const application = computed(() => applications.get(props.layerId));
// Without the app, most components still look as they should. The reason only helps a person when a
// part or the whole component does not show.
const problem = computed(() => {
    const { failures, imitated, problem } = application.value ?? {};
    const isComplete = componentHeights.get(props.layerId) && ! failures?.length;

    return isComplete || imitated?.length ? undefined : problem;
});
const failed = computed(() => preview.value?.diagnostics?.failed?.join(', '));
const opened = ref('');
const draft = ref('');
const failure = ref('');
const busy = ref(false);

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
    v-if="
      problem ||
        failed ||
        application?.imitated?.length ||
        application?.failures?.length ||
        application?.requests.length
    "
    class="instance"
  >
    <h4>{{ $t('application') }}</h4>
    <p
      v-if="application?.imitated?.length"
      class="muted break-words"
      role="status"
    >
      {{ $t('imitated', { names: application.imitated.join(', ') }) }}
    </p>
    <p
      v-if="failed"
      class="notice break-words"
      role="status"
    >
      {{ $t('pluginsFailed', { names: failed }) }}
    </p>
    <p
      v-if="problem"
      class="notice"
      role="status"
    >
      {{ $t('applicationProblem', { problem }) }}
    </p>
    <div
      v-if="application?.failures?.length"
      class="notice"
      role="status"
    >
      <p>{{ $t('emptyParts') }}</p>
      <ul class="mt-1 list-disc pl-4">
        <li
          v-for="reason in application.failures"
          :key="reason"
          class="break-words"
        >
          {{ reason }}
        </li>
      </ul>
    </div>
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
            :readonly="preview?.patchOnly"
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
            v-if="preview?.patchOnly"
            class="muted"
          >
            {{ $t('patchOnly') }}
          </p>
          <div
            v-if="!preview?.patchOnly"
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
