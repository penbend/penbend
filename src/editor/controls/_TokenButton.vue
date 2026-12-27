<script setup lang="ts">
import { Blocks } from '@lucide/vue';
import { computed, inject, ref } from 'vue';

import TokenMenu from './_TokenMenu.vue';
import Popover from './Popover.vue';
import { fieldTokens } from './tokens';
import ToolButton from './ToolButton.vue';

const props = defineProps<{ property: string; label: string }>();
const tokens = inject(fieldTokens, undefined);
const anchor = ref<HTMLElement>();
const open = ref(false);
const own = computed(() => tokens?.own(props.property) ?? []);
const more = computed(() => tokens?.more(props.property) ?? []);
const link = computed(() => tokens?.link(props.property));
const isLinked = computed(() => own.value.some(({ value }) => value === link.value));

function choose(value: string): void {
    tokens?.preview(props.property);
    tokens?.choose(props.property, value);
    open.value = false;
}
</script>
<template>
  <span
    v-if="own.length || more.length"
    ref="anchor"
    :class="{ linked: isLinked || open }"
    class="token-button"
  >
    <ToolButton
      :aria-expanded="open"
      :tooltip="$t('chooseNameToken', { name: label.toLowerCase() })"
      variant="icon"
      @click.stop.prevent="open = !open"
    >
      <Blocks />
    </ToolButton>
    <Popover
      v-model="open"
      :anchor="anchor"
      :aria-label="$t('chooseNameToken', { name: label.toLowerCase() })"
      class="token-picker"
      data-keyboard-scope
    >
      <TokenMenu
        v-if="open"
        :link="link"
        :more="more"
        :tokens="own"
        @choose="choose"
        @preview="tokens?.preview(property, $event)"
      />
    </Popover>
  </span>
</template>
<style scoped>
.token-button {
    display: inline-flex;
    flex: none;
}
.token-button.linked > button {
    color: var(--signal);
}
.token-picker:popover-open {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    width: 254px;
}
</style>
