<script setup lang="ts">
import { ArrowRight } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import { themeKey } from '../../core/model';
import { projectTheme, reviewColors } from '../../core/theme';
import { ColorSwatch, InputControl, ToolButton } from '../controls';
import { type Preview, previews } from '../preview/session';
import { applyColors } from '../preview/vite';
import ReviewDialog from './ReviewDialog.vue';

const props = defineProps<{ project: string; overrides: Record<string, string> }>();
const emit = defineEmits<{
    close: [];
    export: [];
    applied: [updates: Preview[], names: string[]];
}>();
const active = computed(() =>
    [...previews.values()].filter((preview) => themeKey(preview.source) === props.project),
);
const connection = computed(() => projectTheme(active.value));
const reason = computed(() => connection.value.reason);
const theme = computed(
    () => connection.value.theme ?? { tokens: {}, path: 'Draft colors', version: '' },
);
const projectName = computed(() => active.value[0]?.source.path.split('/')[0]);
const fields = computed(() => reviewColors(theme.value, props.overrides));
const available = computed(() =>
    fields.value.filter((field) => ! field.reason).map((field) => field.name),
);
const selected = ref(available.value);
// The previews can still load after another update. Their colors join the review then.
watch(available, (names, previous) => {
    const added = names.filter((name) => ! previous.includes(name));
    selected.value = [...selected.value.filter((name) => names.includes(name)), ...added];
});

async function apply(): Promise<void> {
    if (reason.value || ! connection.value.theme) {
        return;
    }

    const edits = Object.fromEntries(selected.value.map((name) => [name, props.overrides[name]]));
    const updates = await applyColors(active.value, edits);
    emit('applied', updates, selected.value);
}
</script>
<template>
  <ReviewDialog
    v-slot="{ busy }"
    :title="fields.some((f) => !f.value.startsWith('#')) ? $t('reviewTokens') : $t('reviewColors')"
    :path="projectName ? projectName + '/' + theme.path : theme.path"
    :read-only="!!reason"
    :count="selected.length"
    :submit="apply"
    @close="emit('close')"
  >
    <ToolButton
      :disabled="busy"
      @click="emit('export')"
    >
      {{ $t('exportCode') }}
    </ToolButton>
    <p
      v-if="reason"
      class="my-3"
    >
      {{ reason }}
    </p>
    <p
      v-if="! (reason)"
      class="my-3"
    >
      {{ $t('theseTokensAreSharedAcross') }} {{ projectName }}{{ $t('applyingThemUpdatesEveryUseOfTheSelected') }}
    </p>
    <div
      v-for="field in fields"
      :key="field.name"
      class="token"
    >
      <label class="row">
        <InputControl
          v-model="selected"
          variant="bare"
          type="checkbox"
          :value="field.name"
          :disabled="busy || !!reason || !!field.reason"
          :aria-label="field.name"
        />
        <strong class="grow break-all">{{ field.name }}</strong>
        <span
          v-if="field.reason"
          class="muted"
        >{{ field.reason }}</span>
        <template v-if="field.previous">
          <ColorSwatch
            :color="field.previous"
            :size="22"
          /><code>{{ field.previous }}</code><ArrowRight />
        </template>
        <ColorSwatch
          :color="field.value"
          :size="22"
        /><code>{{ field.value }}</code>
      </label>
      <div
        v-if="selected.includes(field.name)"
        class="diff mt-2"
      >
        <div class="muted">
          {{ $t('line2') }} {{ field.line }}
        </div>
        <pre class="removed">{{ $t('subtract') }} {{ field.before }}</pre>
        <pre class="added">+ {{ field.after }}</pre>
      </div>
    </div>
    <p
      v-if="fields.some((f) => f.reason === 'Export only')"
      class="muted mt-2"
    >
      {{ $t('onlySupportedTokensDeclaredOnceInTheConnected') }}
    </p>
  </ReviewDialog>
</template>
<style scoped>
.token {
    border-top: 1px solid var(--edge);
    padding: 14px 0;
}
label {
    cursor: pointer;
    flex-wrap: wrap;
}
code {
    font-size: 12px;
}
</style>
