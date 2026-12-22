<script setup lang="ts">
import {
    CornerDownRight,
    MoveHorizontal,
    MoveVertical,
    Plus,
    Search,
    Square,
    Type,
    X,
} from '@lucide/vue';
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';

import { compatible } from '../../core/metrics';
import { ControlGroup, DropdownMenu, InputControl, Popover, ToolButton } from '../controls';
import ProjectColors from './ProjectColors.vue';
import TokenList from './TokenList.vue';

import type { Page } from '../../core/model';

interface Props {
    page: Page;
    projectPage: Page;
}

const props = defineProps<Props>();
const filter = defineModel<string>('filter', { required: true });
const emit = defineEmits<{
    add: [name: string, value: string | number];
    color: [project: string, name: string, value?: string];
    review: [project: string];
    metric: [name: string, event: Event];
    token: [name: string, event: Event];
}>();

const tokenQuery = computed(() => filter.value.toLowerCase().trim());
const rows = computed(() => {
    const colors = Object.entries(props.page.tokens).map(([name, value]) => ({
        name,
        value,
        color: true,
    }));
    const metrics = Object.entries(props.page.metrics ?? {}).map(([name, value]) => ({
        name,
        value: value + 'px',
        color: false,
    }));

    return [...colors, ...metrics].filter(({ name, value }) =>
        (name + ' ' + value).toLowerCase().includes(tokenQuery.value),
    );
});

const { t } = useI18n();
const anchor = useTemplateRef('anchor');
const project = useTemplateRef('project');
const searchBox = useTemplateRef('searchBox');
const searching = ref(false);
const types = [
    { label: 'tokenColor', icon: Square, prefix: '' },
    { label: 'radius', icon: CornerDownRight, prefix: 'radius-' },
    { label: 'spacing', icon: MoveHorizontal, prefix: 'space-' },
    { label: 'tokenSize', icon: Type, prefix: 'text-' },
    { label: 'tokenLeading', icon: MoveVertical, prefix: 'leading-' },
];
const actions = computed(() =>
    types.map((type) => ({
        icon: type.icon,
        label: t(type.label),
        separator: type.prefix === 'space-' || type.prefix === 'text-',
        action: () => begin(type.prefix),
    })),
);

async function search(): Promise<void> {
    searching.value = ! (searching.value || filter.value);
    filter.value = '';

    if (searching.value) {
        await nextTick();
        searchBox.value?.querySelector('input')?.focus();
    }
}

const creating = ref(false);
const prefix = ref('');
const typeLabel = computed(() => types.find((type) => type.prefix === prefix.value)!.label);
const name = ref('');
const color = ref('#7566ff');
const size = ref(16);
const key = computed(() => prefix.value + name.value.trim());
const duplicate = computed(
    () => key.value in props.page.tokens || key.value in (props.page.metrics ?? {}),
);
const validName = computed(() => /^[a-z][a-z0-9-]{0,80}$/i.test(key.value) && !! name.value.trim());

function minimum(token: string): number {
    return compatible('size', token) || compatible('lineHeight', token) ? 1 : 0;
}

function begin(type: string): void {
    prefix.value = type;
    name.value = '';
    creating.value = true;
}

function create(): void {
    if (! validName.value || duplicate.value) {
        return;
    }

    emit('add', key.value, prefix.value ? Number(size.value) : color.value);
    filter.value = '';
    creating.value = false;
    searching.value = false;
}

function changeProjectColor(project: string, name: string, value?: string): void {
    emit('color', project, name, value);
}
</script>

<template>
  <div
    ref="searchBox"
    class="row theme-header"
  >
    <span
      v-if="!searching && !filter"
      class="grow muted"
    >{{ (project?.count ?? 0) + rows.length }} {{ $t('tokens') }}</span>
    <ControlGroup
      v-if="searching || filter"
      class="grow min-w-0"
    >
      <Search /><InputControl
        v-model="filter"
        variant="bare"
        type="search"
        :aria-label="$t('filterTokens')"
        :placeholder="$t('findAToken')"
      />
    </ControlGroup>
    <ToolButton
      variant="icon"
      :tooltip="searching || filter ? $t('close') : $t('searchTokens')"
      @click="search"
    >
      <component :is="searching || filter ? X : Search" />
    </ToolButton>
    <div ref="anchor">
      <DropdownMenu
        :label="$t('tokenAdd')"
        :items="actions"
        placement="bottom-start"
      >
        <Plus />
      </DropdownMenu>
    </div>
  </div>
  <Popover
    v-model="creating"
    :anchor="anchor"
    placement="bottom-start"
    :aria-label="$t('tokenAdd')"
  >
    <form
      v-if="creating"
      class="grid gap-2 w-52"
      @submit.prevent="create"
    >
      <h4>{{ $t('tokenAdd') }}</h4>
      <span class="muted">{{ $t(typeLabel) }}</span>
      <div class="row">
        <span
          v-if="prefix"
          class="muted"
        >{{ prefix }}</span>
        <InputControl
          v-model="name"
          autofocus
          required
          class="grow min-w-0"
          :aria-label="$t('tokenName')"
          :placeholder="$t('tokenName')"
          :maxlength="81 - prefix.length"
        />
      </div>
      <span
        v-if="duplicate"
        class="muted"
      >{{ $t('tokenDuplicate') }}</span>
      <InputControl
        v-if="!prefix"
        v-model="color"
        variant="bare"
        type="color"
        class="w-full"
        :aria-label="$t('tokenValue')"
      />
      <label
        v-if="prefix"
        class="row"
      ><InputControl
        v-model.number="size"
        required
        class="grow min-w-0"
        :aria-label="$t('tokenValue')"
        type="number"
        step="any"
        :min="minimum(key)"
        max="9999"
      />{{ $t('px') }}</label>
      <ToolButton
        type="submit"
        variant="primary"
        :disabled="!validName || duplicate"
      >
        {{ $t('tokenCreate') }}
      </ToolButton>
    </form>
  </Popover>
  <ProjectColors
    ref="project"
    :filter="filter"
    :page="projectPage"
    @color="changeProjectColor"
    @review="emit('review', $event)"
  />
  <h4 v-if="rows.length">
    {{ $t('canvasTokens') }}
  </h4>
  <TokenList :rows="rows">
    <template #default="{ row }">
      <div class="row">
        <InputControl
          v-if="row.color"
          variant="bare"
          type="color"
          :aria-label="$t('tokenNameLabel', { name: row.name })"
          :value="row.value"
          @change="emit('token', row.name, $event)"
        />
        <span v-if="row.color">{{ row.value }}</span>
        <InputControl
          v-if="!row.color"
          type="number"
          class="grow min-w-0"
          :aria-label="$t('tokenNameLabel', { name: row.name })"
          :value="page.metrics?.[row.name]"
          step="any"
          :min="minimum(row.name)"
          max="9999"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="emit('metric', row.name, $event)"
        />
        <span
          v-if="!row.color"
          class="muted"
        >{{ $t('px') }}</span>
      </div>
      <span class="muted">{{ $t('tokenCanvas') }}</span>
    </template>
  </TokenList>
</template>

<style scoped>
.theme-header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--chrome);
    padding: 6px 4px;
    gap: 2px;
}
</style>
