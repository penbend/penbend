<script setup lang="ts">
import { Bot } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { ToolButton } from '../controls';
import { useFileAgents } from '../useFileAgents';

import type { AgentWork } from '../../core/agentWork';
import type { CanvasIndex } from '../../core/canvasFiles';

// Say that an agent works, and where. The view of the person never moves without a click.
const props = defineProps<{ canvases: CanvasIndex['items']; current?: string }>();
const emit = defineEmits<{ canvas: [id: string] }>();
const { t } = useI18n();
const { agents, openDesign } = useFileAgents();

function canvasOf({ canvas }: AgentWork): CanvasIndex['items'][number] | undefined {
    return props.canvases.find((item) => item.id === canvas && canvas !== props.current);
}

function describe(agent: AgentWork): string {
    const { person, design } = agent;
    const place = canvasOf(agent)?.name;

    if (design) {
        return t('agentWorksIn', { place: design.name });
    }

    if (person) {
        return place
            ? t('personAgentWorksOn', { person, place })
            : t('personAgentWorks', { person });
    }

    return place ? t('agentWorksOn', { place }) : t('agentWorks');
}

const items = computed(() =>
    agents.value.map((agent) => ({
        id: agent.id,
        text: describe(agent),
        design: agent.design?.file,
        canvas: agent.design ? undefined : canvasOf(agent)?.id,
    })),
);
</script>

<template>
  <div
    v-if="items.length"
    class="agent-badges"
    role="status"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
  >
    <div
      v-for="item in items"
      :key="item.id"
      class="agent-badge"
    >
      <Bot aria-hidden="true" />
      <span class="truncate">{{ item.text }}</span>
      <ToolButton
        v-if="item.canvas"
        @click="emit('canvas', item.canvas)"
      >
        {{ $t('openPlace') }}
      </ToolButton>
      <ToolButton
        v-if="item.design && openDesign"
        @click="openDesign(item.design)"
      >
        {{ $t('openPlace') }}
      </ToolButton>
    </div>
  </div>
</template>

<style scoped>
.agent-badges {
    position: absolute;
    z-index: 7;
    top: 16px;
    right: 16px;
    display: grid;
    justify-items: end;
    gap: 6px;
    max-width: 45%;
}
.agent-badge {
    display: flex;
    min-width: 0;
    max-width: 100%;
    align-items: center;
    gap: 8px;
    border-radius: 8px;
    background: var(--color-agent);
    color: white;
    padding: 5px 10px;
    font-size: 12px;
}
.agent-badge svg {
    width: 15px;
    height: 15px;
    flex: none;
}
.agent-badge button {
    border-radius: 5px;
    background: rgb(255 255 255 / 18%);
    color: inherit;
    padding: 2px 8px;
}
.agent-badge button:hover {
    background: rgb(255 255 255 / 30%);
}
</style>
