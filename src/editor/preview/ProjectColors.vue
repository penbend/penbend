<script setup lang="ts">
import { RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';

import {
    type DesignToken,
    expandHex,
    normalizedToken,
    projectTheme,
    tokenLiteral,
} from '../../core/theme';
import { InputControl, ToolButton } from '../../ui';
import { keyFor, previewFor, previews } from './session';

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
const open = ref('');
const categories = ['Typography', 'Spacing', 'Radii', 'Shadows'];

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

const themes = computed(() => {
    const groups = new Map<
        string,
        {
            design: Record<string, DesignToken>;
            editable: Set<string>;
            usage: Record<string, string[]>;
            name: string;
            values: Record<string, string>;
            reason: string;
            dirty: boolean;
        }
    >();

    for (const layer of props.page.nodes) {
        if (! layer.source?.vite) {
            continue;
        }

        const { vite, path } = layer.source;
        const defaults = previews.get(keyFor(layer.source))?.colors;
        const overrides = props.page.viteTokens?.[vite];

        if (! defaults && ! overrides) {
            continue;
        }

        if (! groups.has(vite)) {
            const active = [...previews.values()].filter((preview) => preview.source.vite === vite);
            groups.set(vite, {
                name: path.split('/')[0],
                values: {},
                design: {},
                editable: new Set(),
                usage: {},
                reason: projectTheme(active).reason,
                dirty: !! Object.keys(overrides ?? {}).length,
            });
        }

        const group = groups.get(vite)!;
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
            if (! Object.keys(group.design).length && ! Object.keys(group.values).length) {
                groups.delete(id);
            }
        }
    }

    return groups;
});
</script>
<template>
  <template
    v-for="[project, theme] in themes"
    :key="project"
  >
    <div class="row">
      <h4
        class="grow"
        :title="'Applies to all ' + theme.name + ' previews in this draft'"
      >
        {{ theme.name }} {{ $t('designSystem') }}
      </h4>
      <span class="muted mr-2">{{ Object.keys(theme.values).length + Object.keys(theme.design).length }} {{ $t('tokens') }}</span>
    </div>
    <p
      v-if="theme.reason"
      class="muted px-2"
    >
      {{ theme.reason }}
    </p>
    <ToolButton
      v-if="! (theme.reason) && (theme.dirty)"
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
    <label
      v-if="!filter"
      class="row muted px-2"
    ><InputControl
      v-model="showDefaults"
      variant="bare"
      type="checkbox"
    />{{ $t('showUnusedDefaults') }}</label>
    <details
      v-for="kind in categories.filter((k) =>
        Object.values(theme.design).some((t) => t.kind === k),
      )"
      :key="kind"
      :open="!!filter"
      class="category"
    >
      <summary>
        {{ kind }}
        <span>{{ Object.values(theme.design).filter((t) => t.kind === kind).length }}</span>
      </summary>
      <template
        v-for="[key, token] in Object.entries(theme.design)
          .filter(([, t]) => t.kind === kind)
          .sort(([a], [b]) => Number(theme.editable.has(b)) - Number(theme.editable.has(a)))"
        :key="key"
      >
        <div
          class="system-row"
          :class="{ changed: page.viteTokens?.[project]?.[key] }"
        >
          <ToolButton
            class="row usage"
            :aria-label="'Uses of ' + key"
            :tooltip="key"
            @click="open = open === project + key ? '' : project + key"
          >
            <i v-if="kind === 'Typography'">{{ $t('aa') }}</i><i v-if="! (kind === 'Typography') && (kind === 'Spacing')">{{ $t('symbol8596') }}</i><i
              v-if="! (kind === 'Typography') && ! (kind === 'Spacing')"
              :style="
                kind === 'Radii'
                  ? { borderRadius: page.viteTokens?.[project]?.[key] ?? token.value }
                  : { boxShadow: page.viteTokens?.[project]?.[key] ?? token.value }
              "
              class="specimen"
            />
            <span class="grow truncate">{{ key }}</span><small>{{
              theme.usage[key]?.length ?? 0
            }}</small>
          </ToolButton>
          <div class="row">
            <InputControl
              class="grow min-w-0"
              :value="page.viteTokens?.[project]?.[key] ?? token.value"
              :aria-label="'Value of ' + key"
              :title="token.value"
              @input="($event.target as HTMLInputElement).setCustomValidity('')"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
              @change="update($event, project, key, token)"
            />
            <ToolButton
              v-if="page.viteTokens?.[project]?.[key]"
              variant="icon"
              :tooltip="'Reset ' + key"
              @click="emit('color', project, key)"
            >
              <RotateCcw />
            </ToolButton>
          </div>
          <div
            v-if="open === project + key"
            class="refs"
          >
            <strong>{{
              theme.editable.has(key) ? 'Project stylesheet' : 'Preview only'
            }}</strong>
            <div
              v-for="use in theme.usage[key]"
              :key="use"
            >
              {{ use }}
            </div>
            <span v-if="!theme.usage[key]?.length">{{ $t('noDirectMatchesInLoadedFiles') }}</span>
          </div>
        </div>
      </template>
    </details>
    <details
      v-if="Object.keys(theme.values).length"
      open
      class="category"
    >
      <summary>
        {{ $t('colors') }} <span>{{ Object.keys(theme.values).length }}</span>
      </summary>
      <template
        v-for="(value, name) in theme.values"
        :key="name"
      >
        <div class="row px-1 token-row">
          <InputControl
            variant="bare"
            type="color"
            :aria-label="name"
            :value="value"
            @change="emit('color', project, name, ($event.target as HTMLInputElement).value)"
          />
          <ToolButton
            class="usage truncate grow"
            :aria-label="'Uses of ' + name"
            :tooltip="name"
            @click="open = open === project + name ? '' : project + name"
          >
            <span class="truncate grow">{{ name }}</span><small>{{
              theme.usage[name]?.length ?? 0
            }}</small>
          </ToolButton>
          <InputControl
            variant="bare"
            class="hex"
            :aria-label="name + ' hex'"
            :value="value"
            maxlength="7"
            @change="editHex(project, name, value, $event)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
          <ToolButton
            variant="icon"
            :disabled="!page.viteTokens?.[project]?.[name]"
            :tooltip="'Reset ' + name"
            @click="emit('color', project, name)"
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <div
          v-if="open === project + name"
          class="refs"
        >
          <div
            v-for="use in theme.usage[name]"
            :key="use"
          >
            {{ use }}
          </div>
          <span v-if="!theme.usage[name]?.length">{{ $t('noDirectMatchesInLoadedFiles') }}</span>
        </div>
      </template>
    </details>
  </template>
</template>
<style scoped>
.category {
    border-top: 1px solid var(--divider);
    margin-top: 7px;
    padding: 5px 4px;
}
summary {
    cursor: pointer;
    padding: 7px 3px;
    font-weight: 550;
}
summary span {
    float: right;
    color: var(--subtle-ui);
    font-weight: 400;
}
.usage {
    width: 100%;
    text-align: left;
    padding: 2px;
    min-width: 0;
    gap: 6px;
}
.usage small {
    font-variant-numeric: tabular-nums;
    color: var(--subtle-ui);
}
.usage i {
    width: 18px;
    text-align: center;
    font-style: normal;
    color: var(--subtle-ui);
}
.specimen {
    height: 14px;
    background: var(--active);
    border: 1px solid var(--subtle-ui);
}
.system-row {
    margin-bottom: 8px;
}
.system-row.changed .usage,
.refs strong {
    color: var(--signal);
}
.refs {
    font-size: 11px;
    color: var(--subtle-ui);
    line-height: 1.75;
    overflow-wrap: anywhere;
    padding: 7px 5px;
}
.control:invalid {
    outline: 1px solid var(--warning);
}

.hex {
    width: 63px;
    font:
        12px ui-monospace,
        monospace;
    color: #57575e;
    padding: 4px 3px;
    border-radius: 4px;
    flex-shrink: 0;
}
.hex:hover,
.hex:focus {
    background: white;
}
input[type='color'] {
    flex-shrink: 0;
}
</style>
