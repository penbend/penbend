<script setup lang="ts">
import { computed, ref } from 'vue';

import { themeKey } from '../../core/model';
import { type StyleSource, themeScope, traceToken } from '../../core/styleSource';
import { SelectControl, ToolButton } from '../controls';
import RuleReview from '../inspector/RuleReview.vue';
import { previews } from '../preview/session';

import type { Instance } from '../../core/model';

const props = defineProps<{ project: string; filter?: string }>();
const expanded = ref(false);
const scope = ref(':root');
const selection = ref<{ rule: StyleSource; source: Instance }>();
const sources = computed(() => {
    const declarations = new Map<string, StyleSource>();

    for (const preview of previews.values()) {
        if (themeKey(preview.source) !== props.project) {
            continue;
        }

        for (const rule of preview.styleSources ?? []) {
            if (! rule.property.startsWith('--')) {
                continue;
            }

            const key = rule.origin + rule.property;
            const uses = new Set([...(declarations.get(key)?.uses ?? []), ...(rule.uses ?? [])]);
            declarations.set(key, { ...rule, uses: [...uses] });
        }
    }

    return [...declarations.values()];
});
const scopes = computed(() => [...new Set([':root', ...sources.value.map(themeScope)])]);
const traces = computed(() => {
    const names = new Set(
        sources.value
            .filter((rule) => themeScope(rule) === ':root' || themeScope(rule) === scope.value)
            .map((rule) => rule.property),
    );

    return [...names]
        .filter((name) => name.toLowerCase().includes(props.filter?.toLowerCase() ?? ''))
        .map((name) => ({
            name,
            ...traceToken(sources.value, name, scope.value),
        }));
});

function open(rule: StyleSource): void {
    const preview = [...previews.values()].find(
        (item) =>
            themeKey(item.source) === props.project &&
            item.styleSources?.some((source) => source.origin === rule.origin),
    );

    if (preview) {
        selection.value = { rule, source: preview.source };
    }
}
</script>
<template>
  <details
    v-if="sources.length"
    class="tokens"
    @toggle="expanded = ($event.target as HTMLDetailsElement).open"
  >
    <summary>{{ $t('tokenSources') }}</summary>
    <SelectControl
      v-if="scopes.length > 1"
      v-model="scope"
      :aria-label="$t('themeScope')"
    >
      <option
        v-for="name in scopes"
        :key="name"
        :value="name"
      >
        {{ name }}
      </option>
    </SelectControl>
    <details
      v-for="trace in expanded ? traces : []"
      :key="trace.name"
    >
      <summary>{{ trace.name + ' · ' + (trace.target?.value || $t(trace.reason || 'missingToken')) }}</summary>
      <div
        v-for="item in trace.chain"
        :key="item.origin + item.property"
      >
        <code>{{ item.property + ' → ' + item.value }}</code>
        <div class="muted">
          {{ item.selector + ' · ' + item.path }}:{{ item.line }}
        </div>
      </div>
      <small v-if="trace.reason">{{ $t(trace.reason) }}</small>
      <details v-if="trace.uses.length">
        <summary>{{ $t('tokenLocations') + ' · ' + trace.uses.length }}</summary>
        <div
          v-for="path in trace.uses"
          :key="path"
        >
          {{ path }}
        </div>
      </details>
      <ToolButton
        v-if="trace.target && !trace.reason"
        @click="open(trace.target)"
      >
        {{ $t('checkImpact') }}
      </ToolButton>
    </details>
  </details>
  <RuleReview
    v-if="selection"
    :rule="selection.rule"
    :source="selection.source"
    :scope="scope"
    @close="selection = undefined"
  />
</template>
<style scoped>
.tokens {
    padding: 8px;
    overflow-wrap: anywhere;
}
summary {
    padding-block: 6px;
    cursor: pointer;
}
</style>
