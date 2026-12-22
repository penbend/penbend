<script setup lang="ts">
import { Blocks, Check, Plus, RotateCcw, Unlink, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import { hexColor, toHex, toHSV } from './color';
import ColorSwatch from './ColorSwatch.vue';
import ControlGroup from './ControlGroup.vue';
import { InputControl } from './inputs';
import Popover from './Popover.vue';
import ToolButton from './ToolButton.vue';
import { useInspectorDrag } from './useInspectorDrag';

const p = defineProps<{
    label: string;
    inputLabel?: string;
    value: string;
    resolved?: string;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
    reset?: boolean;
}>();
const emit = defineEmits<{
    edit: [value: string];
    preview: [value?: string];
    reset: [];
    create: [name: string, value: string];
}>();

const anchor = ref<HTMLElement>();
const open = ref(false);
const query = ref('');
const adding = ref(false);
const name = ref('');
const link = computed(() => /^var\((--[\w-]+)\)$/.exec(p.value)?.[1]);
const color = computed(() => {
    if (link.value && p.resolved) {
        return hexColor(p.resolved);
    }

    return hexColor(p.tokens[link.value ?? ''] ?? p.value) ?? hexColor(p.resolved ?? '');
});
const hsv = ref(toHSV(color.value ?? '#ffffff'));
const temporary = ref('');
const shown = computed(
    () => temporary.value || color.value || (link.value && p.resolved) || p.value,
);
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
const drag = useInspectorDrag();
watch(color, (value) => {
    if (! value || temporary.value || toHex(hsv.value) === value) {
        return;
    }

    hsv.value = toHSV(value);
});
watch(open, (visible) => {
    if (! visible) {
        emit('preview');
    }
});

function toggle(): void {
    if (! open.value) {
        query.value = '';
        adding.value = false;
        name.value = '';
    }

    open.value = ! open.value;
}

function pick(value: string): void {
    emit('preview');

    if (value !== p.value) {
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

function change(event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim();
    const value =
        hexColor(raw) ??
        (p.project && (raw === 'transparent' || /^var\(--[\w-]{1,120}\)$/.test(raw))
            ? raw
            : undefined);

    if (value) {
        pick(value);
    } else if (! raw && p.project) {
        emit('reset');
    }

    input.value = value ?? shown.value;
}

function start(event: PointerEvent, hue = false): void {
    const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const before = { ...hsv.value };

    function clamp(value: number): number {
        return Math.max(0, Math.min(1, value));
    }

    function move(ev: PointerEvent): void {
        const x = clamp((ev.clientX - area.left) / area.width);

        if (hue) {
            hsv.value.h = x * 360;
        } else {
            hsv.value.s = x;
            hsv.value.v = 1 - clamp((ev.clientY - area.top) / area.height);
        }

        temporary.value = toHex(hsv.value);
        emit('preview', temporary.value);
    }

    move(event);
    drag(event, move, (abort) => {
        const value = temporary.value;
        emit('preview');
        temporary.value = '';

        if (abort) {
            hsv.value = before;
        } else if (value !== toHex(before)) {
            emit('edit', value);
        }
    });
}

function create(): void {
    if (invalid.value || ! color.value) {
        return;
    }

    emit('create', name.value, color.value);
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
        @click="toggle"
      >
        <ColorSwatch :color="shown" />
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
        @click="toggle"
      >
        {{ link.slice(2) }}
      </ToolButton>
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
      @click="toggle"
    >
      <Blocks />
    </ToolButton>
    <ToolButton
      v-if="project"
      :disabled="!reset"
      :tooltip="$t('resetName', { name: label.toLowerCase() })"
      variant="icon"
      @click="emit('reset')"
    >
      <RotateCcw />
    </ToolButton>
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
        <strong class="grow">{{ label }}</strong>
        <ToolButton
          :tooltip="$t('closeNamePicker', { name: label.toLowerCase() })"
          variant="icon"
          @click="open = false"
        >
          <X />
        </ToolButton>
      </div>
      <div
        :style="{ backgroundColor: 'hsl(' + hsv.h + ' 100% 50%)' }"
        class="spectrum"
        @pointerdown.left.prevent="start($event)"
      >
        <i :style="{ left: hsv.s * 100 + '%', top: (1 - hsv.v) * 100 + '%' }" />
      </div>
      <div
        class="hue"
        @pointerdown.left.prevent="start($event, true)"
      >
        <i :style="{ left: hsv.h / 3.6 + '%' }" />
      </div>
      <ControlGroup>
        {{ $t('hex') }}<InputControl
          v-memo="[shown, label]"
          :aria-label="label + ' hex'"
          :value="shown"
          spellcheck="false"
          variant="bare"
          @change="change"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
        />
      </ControlGroup>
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
          @pointerenter="emit('preview', c)"
          @pointerleave="emit('preview')"
        >
          <ColorSwatch :color="c" />
        </ToolButton>
      </div>
      <div class="token-head row">
        <strong class="grow">{{ project ? 'Project' : 'Canvas' }} {{ $t('tokens') }}</strong>
        <ToolButton
          v-if="!project"
          :disabled="!color"
          :tooltip="$t('saveAsCanvasToken')"
          variant="icon"
          @click="adding = !adding"
        >
          <Plus />
        </ToolButton>
      </div>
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
          @pointerenter="emit('preview', 'var(' + token + ')')"
          @pointerleave="emit('preview')"
        >
          <ColorSwatch :color="hex" /><span class="truncate">{{
            token.slice(2)
          }}</span><small>{{ hex }}</small><Check v-if="link === token" />
        </ToolButton>
        <p
          v-if="!tokens.length"
          class="muted"
        >
          {{ query ? 'No matches' : 'No color tokens' }}
        </p>
      </div>
    </Popover>
  </div>
</template>
<style scoped>
.paint {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
}
.paint .paint-field {
    min-width: 0;
    padding: 0 6px;
}
.paint-field input {
    font-variant-numeric: tabular-nums;
    min-width: 0;
    flex: 1;
}
.paint > button,
.paint-picker .row button {
    padding: 0 4px;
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
.paint .swatch {
    flex: none;
    background: repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0/8px 8px;
}
.paint-picker {
    width: 254px;
}
.paint-picker:popover-open {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
}
.spectrum,
.hue {
    position: relative;
    touch-action: none;
    cursor: crosshair;
}
.spectrum {
    height: 132px;
    border-radius: 6px;
    background-image:
        linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent);
}
.hue {
    height: 12px;
    border-radius: 12px;
    background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
    margin: 2px 0;
}
.paint-picker .spectrum i,
.paint-picker .hue i {
    position: absolute;
    width: 13px;
    height: 13px;
    border: 2px solid white;
    border-radius: 50%;
    box-shadow:
        0 1px 3px #0008,
        inset 0 0 1px #0008;
    transform: translate(-50%, -50%);
    pointer-events: none;
}
.paint-picker .hue i {
    top: 50%;
    border-radius: 3px;
    height: 16px;
    width: 7px;
}
.palette {
    display: flex;
    gap: 7px;
    flex-wrap: wrap;
}
.token-head {
    border-top: 1px solid var(--divider);
    padding-top: 8px;
}
.token-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    max-height: 145px;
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
