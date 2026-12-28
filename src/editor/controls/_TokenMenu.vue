<script setup lang="ts">
import { Check } from '@lucide/vue';
import { computed, ref } from 'vue';

import ColorSwatch from './ColorSwatch.vue';
import { InputControl } from './inputs';
import ToolButton from './ToolButton.vue';

import type { TokenChoice } from './tokens';

// The tokens of the project come first. Those of Tailwind only show in a search, or if the project
// has none of its own.
const props = defineProps<{ tokens: TokenChoice[]; more?: TokenChoice[]; link?: string }>();
const emit = defineEmits<{ choose: [value: string]; preview: [value?: string] }>();
const query = ref('');
const hasOwn = computed(() => props.tokens.length > 0);
const all = computed(() => [...props.tokens, ...(props.more ?? [])]);
const shown = computed(() => {
    const words = query.value.toLowerCase();

    if (! words) {
        return hasOwn.value ? props.tokens : all.value;
    }

    return all.value.filter(({ name, shown }) =>
        (name + ' ' + shown).toLowerCase().includes(words),
    );
});

function variableOf(token: TokenChoice): string | undefined {
    return /^var\((.+)\)$/.exec(token.value)?.[1];
}
</script>
<template>
  <InputControl
    v-if="all.length > 5"
    v-model.trim="query"
    :aria-label="$t('searchTokens')"
    :placeholder="$t('searchTokens')"
    type="search"
  />
  <div class="token-list">
    <ToolButton
      v-for="token in shown"
      :key="token.value"
      :aria-pressed="link === token.value"
      :tooltip="variableOf(token) ?? token.name"
      @click="emit('choose', token.value)"
      @pointerenter="emit('preview', token.value)"
      @pointerleave="emit('preview')"
    >
      <ColorSwatch
        v-if="token.color"
        :color="token.color"
      /><span class="truncate">{{ token.name }}</span><small>{{ token.shown }}</small><Check
        v-if="link === token.value"
      />
    </ToolButton>
    <p
      v-if="!shown.length"
      class="muted"
    >
      {{ $t(query ? 'noMatches' : 'noTokens') }}
    </p>
  </div>
  <p
    v-if="hasOwn && more?.length && !query"
    class="muted"
  >
    {{ $t('searchFindsTailwind') }}
  </p>
</template>
<style scoped>
.token-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    max-height: 220px;
    overflow: auto;
    scrollbar-width: thin;
}
.token-list button {
    justify-content: start;
    padding: 0 4px;
}
.token-list small {
    margin-left: auto;
    color: var(--subtle-ui);
    font-variant-numeric: tabular-nums;
}
.token-list button[aria-pressed='true'] {
    background: var(--surface);
}
</style>
