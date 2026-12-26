<script setup lang="ts">
import { RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';

import { themeKey } from '../../core/model';
import {
    type DesignToken,
    expandHex,
    normalizedToken,
    projectTheme,
    tokenLiteral,
} from '../../core/theme';
import { InputControl, ToolButton } from '../controls';
import { appName } from '../preview/apps';
import { keyFor, previewFor, previews } from '../preview/session';
import ThemeSources from './_ThemeSources.vue';
import { type ThemeRow } from './themeTokens';
import TokenList from './TokenList.vue';

import type { Page } from '../../core/model';

const props = defineProps<{ page: Page; filter?: string }>();
const emit = defineEmits<{
    review: [project: string];
    color: [project: string, name: string, value?: string];
}>();

function editHex(project: string, name: string, previous: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim().replace(/^#/, '');

    if (! /^([a-f0-9]{3}|[a-f0-9]{6})$/i.test(value)) {
        input.value = previous;

        return;
    }

    input.value = expandHex('#' + value).toLowerCase();

    if (input.value !== previous) {
        emit('color', project, name, input.value);
    }
}

const showDefaults = ref(false);

function update(event: Event, project: string, key: string, token: DesignToken): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();

    if (! tokenLiteral(key, value)) {
        input.setCustomValidity('Use a simple value like the existing token.');
        input.reportValidity();
        input.value = props.page.viteTokens?.[project]?.[key] ?? token.value;

        return;
    }

    emit(
        'color',
        project,
        key,
        normalizedToken(value) === normalizedToken(token.value) ? undefined : value,
    );
}

interface Theme {
    design: Record<string, DesignToken>;
    editable: Set<string>;
    usage: Record<string, string[]>;
    name: string;
    values: Record<string, string>;
    reason: string;
    dirty: boolean;
}

const themes = computed(() => {
    const groups = new Map<string, Theme>();

    for (const layer of props.page.nodes) {
        if (! layer.source?.vite) {
            continue;
        }

        const { path } = layer.source;
        const project = themeKey(layer.source);
        const defaults = previews.get(keyFor(layer.source))?.colors;
        const overrides = props.page.viteTokens?.[project];

        if (! defaults && ! overrides) {
            continue;
        }

        if (! groups.has(project)) {
            const active = [...previews.values()].filter(
                (preview) => themeKey(preview.source) === project,
            );
            groups.set(project, {
                name: appName(layer.source) ?? path.split('/')[0],
                values: {},
                design: {},
                editable: new Set(),
                usage: {},
                reason: projectTheme(active).reason,
                dirty: !! Object.keys(overrides ?? {}).length,
            });
        }

        const group = groups.get(project)!;
        const theme = previewFor(layer.source)?.theme;
        Object.assign(group.design, theme?.design);

        for (const key of Object.keys(theme?.tokens ?? {})) {
            group.editable.add(key);
        }

        for (const [key, locations] of Object.entries(theme?.usage ?? {})) {
            group.usage[key] = [...new Set([...(group.usage[key] ?? []), ...locations])];
        }

        Object.assign(
            group.values,
            defaults,
            Object.fromEntries(
                Object.entries(overrides ?? {}).filter(([, value]) => value.startsWith('#')),
            ),
        );
    }

    const term = props.filter?.trim().toLowerCase();

    if (! term && ! showDefaults.value) {
        for (const [project, group] of groups) {
            group.design = Object.fromEntries(
                Object.entries(group.design).filter(
                    ([key]) =>
                        group.editable.has(key) ||
                        group.usage[key]?.length ||
                        props.page.viteTokens?.[project]?.[key],
                ),
            );
        }
    }

    if (term) {
        for (const group of groups.values()) {
            group.design = Object.fromEntries(
                Object.entries(group.design).filter(([key, token]) =>
                    (key + ' ' + token.value + ' ' + token.kind).toLowerCase().includes(term),
                ),
            );
            group.values = Object.fromEntries(
                Object.entries(group.values).filter(([key, value]) =>
                    (key + ' ' + value).toLowerCase().includes(term),
                ),
            );
        }
    }

    if (props.filter) {
        for (const [id, group] of groups) {
            const matchesScope = [...previews.values()].some(
                (preview) =>
                    themeKey(preview.source) === id &&
                    preview.styleSources?.some(
                        (item) =>
                            item.property.startsWith('--') &&
                            item.property.toLowerCase().includes(term ?? ''),
                    ),
            );

            if (
                ! matchesScope &&
                ! Object.keys(group.design).length &&
                ! Object.keys(group.values).length
            ) {
                groups.delete(id);
            }
        }
    }

    return groups;
});

const count = computed(() => {
    let total = 0;

    for (const group of themes.value.values()) {
        total += Object.keys(group.design).length + Object.keys(group.values).length;
    }

    return total;
});

defineExpose({ count });

function rows(project: string, theme: Theme): ThemeRow[] {
    const overrides = props.page.viteTokens?.[project] ?? {};
    const colors = Object.entries(theme.values).map(([name, value]) => ({
        name,
        value,
        color: true,
        changed: name in overrides,
    }));
    const metrics = Object.entries(theme.design)
        .sort(([a], [b]) => Number(theme.editable.has(b)) - Number(theme.editable.has(a)))
        .map(([name, token]) => ({
            name,
            value: overrides[name] ?? token.value,
            color: false,
            changed: name in overrides,
        }));

    return [...colors, ...metrics];
}
</script>
<template>
  <template
    v-for="[project, theme] in themes"
    :key="project"
  >
    <div class="row">
      <h4
        class="grow"
        :data-tooltip="$t('appliesToPreviews', { name: theme.name })"
      >
        {{ theme.name }} {{ $t('designSystem') }}
      </h4>
      <span
        v-if="theme.reason"
        class="muted mr-2"
        :data-tooltip="theme.reason"
      >{{ $t('tokenPreview') }}</span>
    </div>
    <ThemeSources
      :project="project"
      :filter="filter"
    />
    <ToolButton
      v-if="!theme.reason && theme.dirty"
      variant="primary"
      class="mx-2"
      @click="emit('review', project)"
    >
      {{
        Object.values(page.viteTokens?.[project] ?? {}).some((v) => !v.startsWith('#'))
          ? 'Review tokens'
          : 'Review colors'
      }}
    </ToolButton>
    <TokenList :rows="rows(project, theme)">
      <template #default="{ row }">
        <div class="row">
          <InputControl
            v-if="row.color"
            type="color"
            variant="bare"
            :aria-label="row.name"
            :value="row.value"
            @change="emit('color', project, row.name, ($event.target as HTMLInputElement).value)"
          />
          <InputControl
            class="grow min-w-0"
            :value="row.value"
            :aria-label="row.color ? $t('hexLabel', { name: row.name }) : $t('valueLabel', { name: row.name })"
            :maxlength="row.color ? 7 : 240"
            @input="($event.target as HTMLInputElement).setCustomValidity('')"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @change="row.color ? editHex(project, row.name, row.value, $event) : update($event, project, row.name, theme.design[row.name])"
          />
          <ToolButton
            v-if="row.changed"
            variant="icon"
            :tooltip="$t('resetName', { name: row.name })"
            @click="emit('color', project, row.name)"
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <div class="refs muted">
          <strong :data-tooltip="theme.reason">{{ !theme.reason && theme.editable.has(row.name) ? $t('tokenProject') : $t('tokenPreview') }}</strong>
          <div
            v-for="use in theme.usage[row.name]"
            :key="use"
          >
            {{ use }}
          </div>
        </div>
      </template>
    </TokenList>
  </template>
  <label
    v-if="!filter && themes.size"
    class="row muted px-2"
  >
    <InputControl
      v-model="showDefaults"
      variant="bare"
      type="checkbox"
    />{{ $t('showUnusedDefaults') }}
  </label>
</template>
<style scoped>
.refs {
    max-height: 160px;
    overflow: auto;
    font-size: 11px;
    line-height: 1.75;
    overflow-wrap: anywhere;
}
input[type='color'] {
    width: 28px;
    flex-shrink: 0;
}
</style>
