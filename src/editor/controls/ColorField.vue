<script setup lang="ts">
import { Blocks, Check, Pipette, Plus, Unlink, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import { fromChannels, hexColor, toChannels } from '../../core/color';
import ColorPicker from './_ColorPicker.vue';
import ColorSwatch from './ColorSwatch.vue';
import ControlGroup from './ControlGroup.vue';
import DecimalInput from './DecimalInput.vue';
import { InputControl } from './inputs';
import Popover from './Popover.vue';
import ToolButton from './ToolButton.vue';

const p = defineProps<{
    label: string;
    inputLabel?: string;
    value: string;
    resolved?: string;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
}>();
const emit = defineEmits<{
    edit: [value: string];
    preview: [value?: string];
    reset: [];
    create: [name: string, value: string];
}>();

// Not every browser can take a color from the screen.
const eyeDropper = (
    window as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
).EyeDropper;
const anchor = ref<HTMLElement>();
const open = ref(false);
const tab = ref<'color' | 'tokens'>('color');
const query = ref('');
const adding = ref(false);
const name = ref('');
const temporary = ref('');
const link = computed(() => /^var\((--[\w-]+)\)$/.exec(p.value)?.[1]);
const color = computed(() => {
    if (link.value && p.resolved) {
        return hexColor(p.resolved);
    }

    return hexColor(p.tokens[link.value ?? ''] ?? p.value) ?? hexColor(p.resolved ?? '');
});
const live = computed(() => temporary.value || color.value);
const shown = computed(() => live.value?.slice(0, 7) || (link.value && p.resolved) || p.value);
const opacity = computed(() => (live.value ? Math.round(toChannels(live.value)[3] * 100) : 100));
const tokens = computed(() =>
    Object.entries(p.tokens).filter(
        ([token, value]) =>
            !! hexColor(value) &&
            (token + ' ' + value).toLowerCase().includes(query.value.toLowerCase()),
    ),
);
const invalid = computed(
    () => ! /^([a-z][\w-]{0,80})$/i.test(name.value) || '--' + name.value in p.tokens,
);
watch(open, (visible) => {
    if (! visible) {
        preview();
    }
});

function toggle(next: typeof tab.value): void {
    if (! open.value) {
        query.value = '';
        adding.value = false;
        name.value = '';
    }

    open.value = ! open.value || tab.value !== next;
    tab.value = next;
}

// The host can show a preview as the current value, so keep the value from before it.
let start: string | undefined;

function preview(value?: string): void {
    start = value === undefined ? undefined : (start ?? p.value);
    temporary.value = value && hexColor(value) ? value : '';
    emit('preview', value);
}

function pick(value: string): void {
    const previous = start ?? p.value;
    preview();

    if (value !== previous) {
        emit('edit', value);
    }
}

function chooseToken(token: string): void {
    pick('var(' + token + ')');
    open.value = false;
}

function restore(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = shown.value;
    input.blur();
}

function withOpacity(hex: string, percent: number): string {
    const [red, green, blue] = toChannels(hex);

    return fromChannels([red, green, blue, Math.max(0, Math.min(100, percent)) / 100]);
}

// A color without an opacity of its own keeps the opacity of the field.
function read(text: string): string | undefined {
    const hex = hexColor(text);

    if (hex) {
        return hex.length === 7 && opacity.value ? withOpacity(hex, opacity.value) : hex;
    }

    return p.project && (text === 'transparent' || /^var\(--[\w-]{1,120}\)$/.test(text))
        ? text
        : undefined;
}

function change(event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim();
    const value = read(raw);

    if (value) {
        pick(value);
    } else if (! raw && p.project) {
        emit('reset');
    }

    input.value = value && hexColor(value) ? value.slice(0, 7) : (value ?? shown.value);
}

function changeOpacity(event: Event): void {
    const text = (event.target as HTMLInputElement).value;

    if (text && live.value) {
        pick(withOpacity(live.value, Number(text)));
    }
}

async function takeColor(): Promise<void> {
    const taken = await new eyeDropper!().open().catch(() => undefined);

    if (taken) {
        pick(read(taken.sRGBHex)!);
    }
}

function create(): void {
    if (invalid.value || ! color.value) {
        return;
    }

    emit('create', name.value, color.value.slice(0, 7));
    adding.value = false;
    name.value = '';
    query.value = '';
}
</script>
<template>
  <div
    ref="anchor"
    class="paint"
  >
    <ControlGroup
      as="div"
      class="paint-field"
    >
      <ToolButton
        :aria-expanded="open"
        :tooltip="$t('editName', { name: label.toLowerCase() })"
        class="swatch"
        type="button"
        variant="icon"
        @click="toggle('color')"
      >
        <ColorSwatch :color="live ?? shown" />
      </ToolButton>
      <InputControl
        v-memo="[shown, inputLabel, label]"
        :aria-label="inputLabel ?? label"
        :value="shown"
        spellcheck="false"
        variant="bare"
        @change="change"
        @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
        @keydown.esc.stop="restore"
      />
      <ToolButton
        v-if="link"
        :tooltip="link"
        class="linked"
        @click="toggle('tokens')"
      >
        {{ link.slice(2) }}
      </ToolButton>
      <label
        v-if="!link && live"
        class="percent"
      ><DecimalInput
        :aria-label="$t('opacityOf', { name: label.toLowerCase() })"
        :max="100"
        :min="0"
        :value="opacity"
        variant="bare"
        @change="changeOpacity"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />%</label>
    </ControlGroup>
    <ToolButton
      v-if="link && color"
      :tooltip="project ? $t('detachNameToken', { name: label.toLowerCase() }) : $t('detachColorToken')"
      variant="icon"
      @click="pick(color)"
    >
      <Unlink />
    </ToolButton>
    <ToolButton
      v-if="! (link && color)"
      :tooltip="$t('chooseNameToken', { name: label.toLowerCase() })"
      variant="icon"
      @click="toggle('tokens')"
    >
      <Blocks />
    </ToolButton>
    <slot>
      <ToolButton
        v-if="eyeDropper"
        :tooltip="$t('takeColor')"
        variant="icon"
        @click="takeColor"
      >
        <Pipette />
      </ToolButton>
    </slot>
    <Popover
      v-model="open"
      :anchor="anchor"
      :aria-label="label + ' picker'"
      :gap="18"
      :offset="-44"
      class="paint-picker"
      data-keyboard-scope
    >
      <div class="row">
        <div class="picker-tabs grow">
          <ToolButton
            :active="tab === 'color'"
            @click="tab = 'color'"
          >
            {{ $t('color') }}
          </ToolButton>
          <ToolButton
            :active="tab === 'tokens'"
            @click="tab = 'tokens'"
          >
            {{ $t('commandTokens') }}
          </ToolButton>
        </div>
        <ToolButton
          v-if="tab === 'tokens' && !project"
          :disabled="!color"
          :tooltip="$t('saveAsCanvasToken')"
          variant="icon"
          @click="adding = !adding"
        >
          <Plus />
        </ToolButton>
        <ToolButton
          :tooltip="$t('closeNamePicker', { name: label.toLowerCase() })"
          variant="icon"
          @click="open = false"
        >
          <X />
        </ToolButton>
      </div>
      <template v-if="open && tab === 'color'">
        <ColorPicker
          :color="color ?? '#ffffff'"
          :label="label"
          @edit="pick"
          @preview="preview"
        />
        <div
          v-if="palette?.length"
          :aria-label="$t('colorsOnThisCanvas')"
          class="palette"
        >
          <ToolButton
            v-for="c in palette"
            :key="c"
            :tooltip="$t('useName', { name: c })"
            class="swatch"
            variant="icon"
            @click="pick(c)"
            @pointerenter="preview(c)"
            @pointerleave="preview()"
          >
            <ColorSwatch :color="c" />
          </ToolButton>
        </div>
      </template>
      <template v-if="open && tab === 'tokens'">
        <div
          v-if="adding"
          class="row"
        >
          <InputControl
            v-model.trim="name"
            :aria-label="$t('newTokenName')"
            :placeholder="$t('tokenName')"
            maxlength="81"
            @keydown.enter.prevent="create"
          />
          <ToolButton
            :disabled="invalid"
            :tooltip="$t('createAndLinkToken')"
            variant="icon"
            @click="create"
          >
            <Check />
          </ToolButton>
        </div>
        <InputControl
          v-if="! (adding) && (Object.keys(p.tokens).length > 5)"
          v-model.trim="query"
          :aria-label="$t('searchColorTokens')"
          :placeholder="$t('searchTokens')"
          type="search"
        />
        <div class="token-list">
          <ToolButton
            v-for="[token, hex] in tokens"
            :key="token"
            :aria-pressed="link === token"
            :tooltip="token"
            @click="chooseToken(token)"
            @pointerenter="preview('var(' + token + ')')"
            @pointerleave="preview()"
          >
            <ColorSwatch :color="hex" /><span class="truncate">{{
              token.slice(2)
            }}</span><small>{{ hex }}</small><Check v-if="link === token" />
          </ToolButton>
          <p
            v-if="!tokens.length"
            class="muted"
          >
            {{ $t(query ? 'noMatches' : 'noColorTokens') }}
          </p>
        </div>
      </template>
    </Popover>
  </div>
</template>
<style scoped>
.paint {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.paint .paint-field {
    min-width: 0;
    flex: 1;
    padding: 0 6px;
}
.paint-field input {
    font-variant-numeric: tabular-nums;
    min-width: 0;
    flex: 1;
}
.percent {
    display: flex;
    align-items: center;
    flex: none;
}
.paint .percent input {
    width: 26px;
    flex: none;
    text-align: right;
}
.paint > button,
.paint-picker .row button.icon {
    width: 24px;
    padding: 0;
    flex-shrink: 0;
}
.paint-field .linked {
    flex-shrink: 0;
    font-size: 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
    max-width: 45%;
    padding: 0 3px;
    color: var(--signal);
}
.paint button.swatch {
    padding: 0;
    background: none;
    min-height: 24px;
    min-width: 24px;
}
.paint-picker:popover-open {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
}
.paint-picker:not(:has(.picker)) {
    width: 254px;
}
.picker-tabs {
    display: flex;
    gap: 2px;
}
.picker-tabs button {
    color: var(--subtle-ui);
}
.picker-tabs button[aria-pressed='true'] {
    color: var(--ink-ui);
    background: var(--active);
}
.palette {
    display: flex;
    gap: 7px;
    flex-wrap: wrap;
}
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
