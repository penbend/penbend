<script setup lang="ts">
import { Bot, Check, Copy } from '@lucide/vue';
import { computed, ref, useTemplateRef, watch } from 'vue';

import { Button, InputControl, RailPanel } from '../controls';
import { agentConfig, type AgentServer } from './agent';

interface AgentPanelProps {
    server: AgentServer;
    folder: string;
    // The absolute path of the design. It is empty until the first save.
    design: string;
    project?: { name: string; root?: string };
}

const props = defineProps<AgentPanelProps>();
const emit = defineEmits<{ save: [] }>();
const only = ref(false);
const edit = ref(false);
const source = ref(false);
const copied = ref(false);
const text = useTemplateRef('text');
const config = computed(() =>
    agentConfig(props.server, {
        target: only.value ? props.design : props.folder,
        edit: edit.value,
        project: source.value ? props.project?.root : undefined,
    }),
);

watch(config, () => {
    copied.value = false;
});

async function copy(): Promise<void> {
    try {
        await navigator.clipboard.writeText(config.value);
        copied.value = true;
    } catch {
        // Without access to the clipboard, a person can copy the selected text.
        getSelection()?.selectAllChildren(text.value!);
    }
}
</script>
<template>
  <RailPanel
    :label="$t('connectAgent')"
    :icon="Bot"
    @open="copied = false"
  >
    <p>{{ only ? $t('localAgentOnlyHelp') : $t('localAgentHelp') }}</p>
    <template v-if="!design">
      <p>{{ $t('localAgentSave') }}</p>
      <Button
        size="sm"
        variant="secondary"
        @click="emit('save')"
      >
        {{ $t('localSave') }}
      </Button>
    </template>
    <label
      v-if="design"
      class="flex items-center gap-2"
    >
      <InputControl
        v-model="only"
        variant="bare"
        type="checkbox"
      />{{ $t('localAgentOnly') }}
    </label>
    <label class="flex items-center gap-2">
      <InputControl
        v-model="edit"
        variant="bare"
        type="checkbox"
      />{{ $t('localAgentEdit') }}
    </label>
    <label
      v-if="project?.root"
      class="flex items-center gap-2"
    >
      <InputControl
        v-model="source"
        variant="bare"
        type="checkbox"
      />{{ $t('localAgentSource', { name: project.name }) }}
    </label>
    <pre
      ref="text"
      class="overflow-auto rounded-control bg-(--surface) p-3 text-[11px] select-text"
    >{{ config }}</pre>
    <Button
      size="sm"
      @click="copy"
    >
      <Check v-if="copied" /><Copy v-if="!copied" />{{ copied ? $t('copied') : $t('copy') }}
    </Button>
  </RailPanel>
</template>
