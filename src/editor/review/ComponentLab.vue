<script setup lang="ts">
import { Check, Component as ComponentIcon, Diamond, Plus, Trash2, X } from '@lucide/vue';
import { computed, ref } from 'vue';

import { editInstance, templateId } from '../../core/instanceChanges';
import { copy, type Instance, type Layer, type Variant } from '../../core/model';
import { DialogSurface, InputControl, ToolButton } from '../controls';
import LiveView from '../preview/LiveView.vue';
import { type ChildView, childViews, type Field } from '../preview/session';

const p = defineProps<{
    mode: 'extract' | 'variants';
    layer: Layer;
    source: Instance;
    child?: ChildView;
    fields: Field[];
    colors?: Record<string, string>;
    definitions?: Layer[];
    suggestion: string;
    folder: string;
    presets?: Variant[];
    canPromote: boolean;
    details: string[];
}>();
const emit = defineEmits<{
    close: [];
    extract: [name: string];
    use: [variant: Variant];
    promote: [variant: Variant];
    save: [variants: Variant[]];
}>();
const name = ref(p.suggestion);
const initial = p.child ? (p.source.nested?.[templateId(p.child.id)] ?? {}) : p.source.values;
const toggle = p.fields.find((field) => field.kind === 'boolean');
const options = ref<Variant[]>(
    p.presets?.length
        ? copy(p.presets)
        : [
              {
                  name: toggle
                      ? toggle.key + ' ' + (! (initial[toggle.key] ?? toggle.initial) ? 'on' : 'off')
                      : 'Variant 1',
                  values: toggle ? { [toggle.key]: ! (initial[toggle.key] ?? toggle.initial) } : {},
              },
          ],
);
const active = ref(0);
const current = computed(() => options.value[active.value]);

function removeVariant(): void {
    options.value.splice(active.value, 1);
    active.value = Math.max(0, active.value - 1);
}

function add(): void {
    options.value.push({
        name: 'Variant ' + (options.value.length + 1),
        values: copy(current.value?.values ?? {}),
    });
    active.value = options.value.length - 1;
}

function edit(field: Field, event: Event): void {
    const element = event.target as HTMLInputElement;

    if (field.kind === 'number' && ! Number.isFinite(element.valueAsNumber)) {
        return;
    }

    let value;

    if (field.kind === 'boolean') {
        value = element.checked;
    } else if (field.kind === 'number') {
        value = element.valueAsNumber;
    } else {
        value = element.value;
    }

    if (value === (initial[field.key] ?? field.initial)) {
        delete current.value.values[field.key];
    } else {
        current.value.values[field.key] = value;
    }
}

const items = computed(() =>
    [{ name: 'Current', values: {} }, ...options.value].map((value, index) => {
        const id = 'variant-preview-' + index;
        const area = p.child
            ? (childViews.get(id)?.find((currentChild) => currentChild.id === p.child?.id) ??
              p.child)
            : { x: 0, y: 0, w: p.layer.w, h: p.layer.h };
        const zoom = area ? Math.min(1, 282 / area.w, 168 / area.h) : 1;

        return {
            name: value.name,
            id,
            area,
            zoom,
            source: editInstance(p.source, p.child?.id, value.values),
        };
    }),
);
</script>
<template>
  <DialogSurface
    surface="chrome"
    modal
    class="lab"
    :class="{ small: mode === 'extract' }"
    :aria-label="mode === 'extract' ? $t('createComponent') : $t('exploreVariants')"
    @close="emit('close')"
  >
    <header class="row">
      <ComponentIcon /><strong class="grow">{{
        mode === 'extract' ? 'Create component' : (child?.name ?? layer.name) + ' variants'
      }}</strong><ToolButton
        variant="icon"
        :tooltip="$t('close')"
        @click="emit('close')"
      >
        <X />
      </ToolButton>
    </header>
    <form
      v-if="mode === 'extract'"
      @submit.prevent="emit('extract', name)"
    >
      <section>
        <label class="prop">{{ $t('componentName') }}<InputControl
          v-model.trim="name"
          autofocus
          required
          pattern="[A-Z][A-Za-z0-9]{0,62}"
          :title="$t('startWithACapitalLetterAndUseOnly')"
        /></label>
        <div class="row muted">
          <Diamond />{{ folder }}/{{ name }}{{ source.path.slice(-4) }}
        </div>
        <h4>{{ $t('props') }}</h4>
        <div class="chips">
          <code
            v-for="item in details"
            :key="item"
          >{{ item }}</code><span
            v-if="!details.length"
            class="muted"
          >{{ $t('noTextProps') }}</span>
        </div>
        <p class="muted">
          {{ $t('keepsClassesAndInlineStylesReviewBothFiles') }}
        </p>
      </section>
      <footer>
        <ToolButton
          type="button"
          @click="emit('close')"
        >
          {{ $t('cancel') }}
        </ToolButton><ToolButton
          variant="primary"
          type="submit"
        >
          {{ $t('createInDraft') }}
        </ToolButton>
      </footer>
    </form>
    <template v-if="! (mode === 'extract')">
      <div class="work">
        <div class="gridlab">
          <div
            v-for="(v, i) in items"
            :key="v.id"
            class="sample"
            :class="{ chosen: i === active + 1 }"
            @click="i && (active = i - 1)"
          >
            <ToolButton
              :disabled="!i"
              :aria-pressed="active + 1 === i"
            >
              <Check v-if="active + 1 === i" />{{ v.name }}
            </ToolButton>
            <div class="stage">
              <div
                class="crop"
                :style="{
                  width: (v.area?.w ?? 0) * v.zoom + 'px',
                  height: (v.area?.h ?? 0) * v.zoom + 'px',
                }"
              >
                <div
                  class="render"
                  :style="{
                    width: layer.w + 'px',
                    height: layer.h + 'px',
                    transform:
                      'scale(' +
                      v.zoom +
                      ') translate(' +
                      -(v.area?.x ?? 0) +
                      'px,' +
                      -(v.area?.y ?? 0) +
                      'px)',
                  }"
                >
                  <LiveView
                    :layer-id="v.id"
                    :source="v.source"
                    :definitions="definitions"
                    :colors="colors"
                  />
                </div>
              </div>
            </div>
          </div>
          <ToolButton
            v-if="options.length < 5"
            class="add"
            @click="add"
          >
            <Plus />{{ $t('addVariant') }}
          </ToolButton>
        </div>
        <section>
          <template v-if="current">
            <div class="row">
              <InputControl
                v-model="current.name"
                :aria-label="$t('variantName')"
                maxlength="40"
                class="grow min-w-0"
              /><ToolButton
                variant="icon"
                :tooltip="$t('deleteVariant')"
                @click="removeVariant"
              >
                <Trash2 />
              </ToolButton>
            </div>
            <label
              v-for="f in fields"
              :key="f.key"
              class="option"
            ><span :class="{ modified: f.key in current.values }">{{ f.key }}</span>
              <InputControl
                v-if="f.kind === 'boolean'"
                variant="bare"
                type="checkbox"
                :checked="!!(current.values[f.key] ?? initial[f.key] ?? f.initial)"
                @change="edit(f, $event)"
              />
              <InputControl
                v-if="! (f.kind === 'boolean')"
                :type="f.kind === 'number' ? 'number' : 'text'"
                :value="current.values[f.key] ?? initial[f.key] ?? f.initial ?? ''"
                @input="edit(f, $event)"
              />
            </label>
          </template>
        </section>
      </div>
      <footer>
        <ToolButton @click="emit('save', options)">
          {{ $t('saveVariants') }}
        </ToolButton><span class="grow" />
        <ToolButton
          v-if="canPromote"
          :disabled="!current || !Object.keys(current.values).length"
          :tooltip="$t('updateChangedDefaultsInTheSharedVueDraft')"
          @click="emit('promote', current)"
        >
          <Diamond />{{ $t('setSharedDefaults') }}
        </ToolButton>
        <ToolButton
          variant="primary"
          :disabled="!current || !Object.keys(current.values).length"
          @click="emit('use', current)"
        >
          {{ $t('useOnInstance') }}
        </ToolButton>
      </footer>
    </template>
  </DialogSurface>
</template>
<style scoped>
.lab .prop {
    color: var(--ink-ui);
}
.lab .row.muted {
    overflow-wrap: anywhere;
    white-space: normal;
}

.lab .control {
    background: var(--surface);
    color: var(--ink-ui);
    border: 1px solid var(--divider);
    border-radius: 6px;
    min-height: 28px;
    padding: 4px 8px;
}
.lab button.primary {
    background: var(--action);
    color: var(--action-ink);
}
.lab button:not(.primary):hover {
    background: var(--over);
}
.lab .muted {
    color: var(--subtle-ui);
}
.lab .option {
    grid-template-columns: 68px minmax(0, 1fr);
}

.lab {
    padding: 0;
    width: min(912px, 96vw);
    font-size: 12px;
}
.small {
    width: min(380px, 96vw);
}
header,
footer {
    display: flex;
    align-items: center;
    padding: 11px 16px;
    gap: 8px;
}
header {
    border-bottom: 1px solid var(--divider);
    font-size: 13px;
}
footer {
    justify-content: flex-end;
    border-top: 1px solid var(--divider);
    flex-wrap: wrap;
}
.lab section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    overflow: auto;
}
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
code,
.sample,
.add {
    border-radius: 8px;
    border: 1px solid var(--divider);
    padding: 4px 8px;
}
.work {
    display: grid;
    grid-template-columns: 1fr 240px;
    max-height: 62vh;
}
.gridlab {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
    align-content: start;
    padding: 16px;
    background: #8881;
    overflow: auto;
}
.sample {
    background: var(--chrome);
    padding: 6px;
    cursor: pointer;
}
.sample.chosen {
    border-color: var(--signal);
    box-shadow: 0 0 0 1px var(--signal);
}
.sample.chosen button,
.modified {
    color: var(--signal);
}
.stage {
    display: grid;
    place-items: center;
    height: 178px;
    pointer-events: none;
}
.crop {
    position: relative;
    overflow: hidden;
}
.render {
    transform-origin: top left;
    position: absolute;
    inset: 0;
}
.add {
    min-height: 44px;
    border-style: dashed;
}
.option {
    display: grid;
    grid-template-columns: 75px minmax(0, 1fr);
    align-items: center;
    gap: 6px;
    overflow-wrap: anywhere;
}
.option input[type='checkbox'] {
    justify-self: start;
}
</style>
