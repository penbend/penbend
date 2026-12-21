<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';

const props = defineProps<{
    path: string;
    source?: string;
    line?: number;
}>();
const viewport = useTemplateRef('viewport');
const selection = useTemplateRef('selection');
const lines = computed(() => {
    const source = props.source ?? '';
    const index = (props.line ?? 0) - 1;
    const rows = source.split('\n');

    if (index < 0 || index >= rows.length) {
        return { before: source };
    }

    return {
        before: index ? rows.slice(0, index).join('\n') + '\n' : '',
        current: rows[index],
        after: index < rows.length - 1 ? '\n' + rows.slice(index + 1).join('\n') : '',
    };
});

onMounted(() => {
    const panel = viewport.value;
    const line = selection.value;

    if (panel && line && props.line) {
        panel.scrollTop = line.offsetTop - panel.clientHeight / 3;
        panel.scrollLeft = Math.max(0, line.offsetLeft - 20);
    }
});
</script>

<template>
  <div class="source-view">
    <code class="break-all">{{ path }}{{ line ? ' · ' + line : '' }}</code>
    <pre
      v-if="source"
      ref="viewport"
    >{{ lines.before }}<mark ref="selection">{{ lines.current }}</mark>{{ lines.after }}</pre>
  </div>
</template>

<style scoped>
.source-view {
    font-size: 11px;
    min-width: 0;
    user-select: text;
}
pre {
    position: relative;
    max-height: 48vh;
    overflow: auto;
    margin-top: 8px;
    padding: 8px;
    border-radius: 6px;
    background: var(--worktop);
}
mark {
    color: var(--signal);
    background: color-mix(in srgb, var(--signal) 15%, transparent);
}
</style>
