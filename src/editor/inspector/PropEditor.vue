<script setup lang="ts">
import { FolderOpen, RotateCcw } from '@lucide/vue';
import { computed, ref, shallowRef } from 'vue';

import { editInstance, editItemLabel, editSlot, templateId } from '../../core/instanceChanges';
import { accepts, type PropShape } from '../../core/propShape';
import { activeBreakpoint } from '../../core/utilities';
import { targets } from '../../frameworks/vue/nested';
import { InputControl, MetricField, SelectControl, ToolButton } from '../../ui';
import { useBoxModel } from '../preview/boxModel';
import {
    type ChildView,
    childViews,
    type Field,
    fields,
    keyFor,
    previewFor,
    previews,
    restoring,
    slotInitial,
} from '../preview/session';
import BoxModel from './_BoxModel.vue';
import StructuredProp from './_StructuredProp.vue';
import ElementEditor from './ElementEditor.vue';

import type { Instance, PropValue } from '../../core/model';

const props = defineProps<{
    inspect?: boolean;
    owner?: string;
    filledSlots?: string[];
    source: Instance;
    overrides?: Record<string, string>;
    child?: ChildView;
    scope?: string;
    shared?: boolean;
    responsive?: boolean;
}>();
const emit = defineEmits<{
    resetSlot: [name: string];
    scope: [name: string];
    update: [source: Instance];
    preview: [source?: Instance];
    browse: [];
}>();
const key = computed(() => keyFor(props.source));
const definitions = computed(() => props.child?.fields ?? fields.get(key.value));
const values = computed(() =>
    props.child ? (props.source.nested?.[templateId(props.child.id)] ?? {}) : props.source.values,
);
const itemLabel = computed(() => props.child?.texts.find((hit) => hit.key === '$item'));

function changeItemLabel(event?: Event): void {
    if (! props.child) {
        return;
    }

    const input = event?.target as HTMLInputElement | undefined;
    emit('update', editItemLabel(props.source, props.child.id, input?.value ?? ''));
}

const entry = computed(() => previewFor(props.source)?.entry);
// A component instance has two editing targets. Its props belong to the
// instance, while styles belong to the single, rendered template root.
const renderedTarget = computed(() => {
    if (props.child) {
        return props.child;
    }

    if (! props.owner || previewFor(props.source)?.isPage) {
        return undefined;
    }

    const roots = childViews
        .get(props.owner)
        ?.filter((site) => site.element?.depth === 0 && ! site.slot);

    return roots?.length === 1 ? roots[0] : undefined;
});

// Keep the picker anchored to the committed measurements while the canvas
// previews options. A layout shift can put another option under the pointer.
const pickerTarget = shallowRef<ChildView>();
const styleTarget = computed(() => {
    const target = renderedTarget.value;

    if (pickerTarget.value && pickerTarget.value.id === target?.id) {
        return pickerTarget.value;
    }

    return target;
});

function previewMetrics(changes?: Record<string, string | undefined>): void {
    const previewsUtility = changes && Object.keys(changes).some((key) => key.startsWith('tw-'));
    pickerTarget.value = previewsUtility ? styleTarget.value : undefined;
    emit('preview', changes ? withChanges(changes) : undefined);
}

const rootScope = ref<string>();
const styleScope = computed(() =>
    props.child
        ? props.scope
        : (rootScope.value ??
          (props.responsive ? activeBreakpoint(styleTarget.value?.element?.utilities ?? []) : '')),
);

function changeScope(scope: string): void {
    if (props.child) {
        emit('scope', scope);
    } else {
        rootScope.value = scope;
    }
}

const outlets = computed(() => {
    if (props.child || props.shared || ! entry.value?.slots) {
        return;
    }

    const slots = { ...entry.value.slots };

    for (const name of props.filledSlots ?? []) {
        if (Object.hasOwn(slots, name)) {
            slots[name] = slotInitial(entry.value, name, true)!;
        }
    }

    return slots;
});

function cancelSlot(event: KeyboardEvent, value: string): void {
    const input = event.target as HTMLInputElement;
    input.value = value;
    input.blur();
}

function setSlot(name: string, initial: string, input?: HTMLInputElement): void {
    const next = editSlot(props.source, name, input?.value ?? '', initial);

    if (input) {
        input.value = next.slots?.[name] ?? initial;
    }

    emit('update', next);
}

const namedLabels = computed(
    () => entry.value?.sites.find((site) => site.id === props.child?.id)?.namedTexts,
);
const literal = computed(() => {
    const slot = entry.value?.sites.find((site) => site.id === props.child?.id)?.slotText;

    if (slot) {
        return slot.value;
    }

    const text = entry.value?.elements.find((site) => site.id === props.child?.id)?.element?.text;

    return text?.kind === 'literal' ? text.value : undefined;
});

function changeLiteral(event: Event, key = '$text', initial = literal.value): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    input.value = value || String(values.value[key] ?? initial);

    if (value) {
        update(key, value === initial ? undefined : value);
    }
}

const targetSite = computed(() =>
    entry.value?.sites.find((site) => site.id === templateId(props.child?.id ?? '')),
);
const schema = computed(() => (props.child ? targetSite.value?.schema : entry.value?.schema));

function supported(shape: PropShape): boolean {
    if (shape.kind === 'array') {
        return !! shape.item && supported(shape.item);
    }

    if (shape.kind === 'object') {
        const members = Object.values(shape.members ?? {});

        return members.length > 0 && members.every(supported);
    }

    return shape.kind !== 'unknown';
}

const structured = computed(() =>
    Object.entries(schema.value ?? {}).flatMap(([name, shape]) => {
        if (shape.kind !== 'object' && shape.kind !== 'array') {
            return [];
        }

        const attribute = targetSite.value?.attrs.find((item) => item.key === name);
        const initial = attribute?.literal ?? shape.initial;
        const locked = !! attribute?.locked || (!! attribute && ! accepts(shape, attribute.literal));

        return [{ name, shape, initial, locked, supported: supported(shape) }];
    }),
);
const unresolved = computed(() =>
    Object.entries(schema.value ?? {})
        .filter(
            ([name, shape]) =>
                shape.kind === 'unknown' &&
                name !== 'children' &&
                ! definitions.value?.some((field) => field.key === name),
        )
        .map(([name]) => name),
);

const stale = computed(
    () =>
        entry.value &&
        Object.keys(props.source.nested ?? {}).some(
            (id) => ! targets(entry.value!).some((site) => site.id === id),
        ),
);

const box = useBoxModel(() =>
    ! stale.value && previews.has(key.value) ? styleTarget.value : undefined,
);

function update(name: string, value?: PropValue): void {
    emit('update', editInstance(props.source, props.child?.id, { [name]: value }));
}

function previewNumber(name: string, value?: number): void {
    const source =
        value === undefined
            ? undefined
            : editInstance(props.source, props.child?.id, { [name]: value });

    emit('preview', source);
}

function updateMany(changes: Record<string, PropValue | undefined>): void {
    emit('update', withChanges(changes));
}

function withChanges(changes: Record<string, PropValue | undefined>): Instance {
    const target = styleTarget.value;

    return target ? editInstance(props.source, target.id, changes) : props.source;
}

function resetTemplate(): void {
    const nested = Object.fromEntries(
        Object.entries(props.source.nested ?? {}).filter(([id]) => ! id.startsWith('n')),
    );
    emit('update', { ...props.source, structure: undefined, nested });
}

function edit(field: Field, event: Event): void {
    const input = event.target as HTMLInputElement;

    if (field.kind === 'number') {
        const value = field.options ? Number(input.value) : input.valueAsNumber;
        update(field.key, Number.isFinite(value) ? value : undefined);
    } else {
        update(field.key, field.kind === 'boolean' ? input.checked : input.value);
    }
}
</script>
<template>
  <section class="instance">
    <div class="row">
      <h4 class="grow truncate">
        {{ child?.classLabel ?? child?.name ?? 'Properties' }}
      </h4>
      <span
        v-if="!child?.element && definitions?.length && !shared"
        class="muted"
        :title="$t('overridesStayWithThisDraftAndItsLinked')"
      >{{ $t('instance') }}</span>
      <span
        v-if="shared"
        class="muted"
        :title="$t('editsAffectAllUsesOfThisComponentIn')"
      >{{ $t('shared') }}</span>
      <ToolButton
        variant="icon"
        :tooltip="source.path + (child ? ' · line ' + child.line : '')"
        :aria-label="$t('browseSourceInProjectLibrary')"
        @click="emit('browse')"
      >
        <FolderOpen />
      </ToolButton>
    </div>
    <BoxModel
      v-if="inspect && box"
      :box="box"
      :component="!styleTarget?.element"
    />
    <template v-if="!inspect">
      <span
        v-if="child?.slot"
        class="muted truncate"
        :title="source.path"
      >{{ $t('slot') }} {{ child.slot }}</span>
      <template v-if="child?.repeated">
        <div
          v-if="itemLabel"
          class="row"
        >
          <label class="prop grow min-w-0">
            <span>{{ $t('itemLabel') }}</span>
            <InputControl
              type="text"
              maxlength="2000"
              :value="itemLabel.value"
              @change="changeItemLabel"
            />
          </label>
          <ToolButton
            variant="icon"
            :tooltip="$t('resetText')"
            :disabled="!source.itemLabels?.[child.id]"
            @click="changeItemLabel()"
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <p class="muted">
          {{ itemLabel ? $t('repeatLabelScope') : $t('repeatScope') }}
        </p>
      </template>
      <template v-if="outlets">
        <h4>{{ $t('slots') }}</h4>
        <div
          v-for="(initial, name) in outlets"
          :key="name"
          v-memo="[owner, initial, source.slots?.[name], filledSlots?.includes(name)]"
          class="row"
          :data-outlet="name"
          :data-owner="owner"
          :title="$t('dropALayerIntoThisSlot')"
        >
          <label class="prop grow min-w-0">
            <span
              class="truncate"
              :title="name"
            >{{
              name === 'default' ? 'Default' : name
            }}</span>
            <InputControl
              type="text"
              maxlength="2000"
              :aria-label="(name === 'default' ? 'Default' : name) + ' slot'"
              :value="source.slots?.[name] ?? initial"
              :placeholder="$t('addText')"
              @change="setSlot(name, initial, $event.target as HTMLInputElement)"
              @keydown.esc.stop="cancelSlot($event, source.slots?.[name] ?? initial)"
            />
          </label>
          <ToolButton
            variant="icon"
            :tooltip="'Reset ' + name + ' slot'"
            :disabled="!filledSlots?.includes(name) && source.slots?.[name] === undefined"
            @click="
              filledSlots?.includes(name) ? emit('resetSlot', name) : setSlot(name, initial)
            "
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <h4 v-if="definitions?.length">
          {{ $t('props') }}
        </h4>
      </template>
      <div
        v-for="(label, name) in namedLabels"
        :key="name"
        v-memo="[child?.id, label.value, values['$slot-' + name]]"
        class="row"
      >
        <label class="prop grow min-w-0">{{ name }} {{ $t('slot2') }}
          <InputControl
            maxlength="2000"
            :value="values['$slot-' + name] ?? label.value"
            @change="changeLiteral($event, '$slot-' + name, label.value)"
          />
        </label>
        <ToolButton
          variant="icon"
          class="self-end"
          :tooltip="'Reset ' + name + ' slot'"
          :disabled="!('$slot-' + name in values)"
          @click="update('$slot-' + name)"
        >
          <RotateCcw />
        </ToolButton>
      </div>
      <!-- Re-measuring the iframe must not rewrite uncommitted input values. -->
      <div
        v-if="literal && !stale"
        v-memo="[literal, values.$text]"
        class="row"
      >
        <label class="prop grow min-w-0">{{ child?.element ? 'Text' : 'Slot text' }}
          <InputControl
            type="text"
            maxlength="2000"
            :value="values.$text ?? literal"
            @change="changeLiteral($event)"
          />
        </label>
        <ToolButton
          variant="icon"
          class="self-end"
          :tooltip="$t('resetText')"
          :disabled="!('$text' in values)"
          @click="update('$text')"
        >
          <RotateCcw />
        </ToolButton>
      </div>
      <p v-if="restoring.has(key) && !previews.has(key)">
        {{ $t('restoringPreview') }}
      </p>
      <ToolButton
        v-if="!previews.has(key) && !restoring.has(key)"
        variant="primary"
        @click="emit('browse')"
      >
        {{ $t('reconnectPreview') }}
      </ToolButton>
      <div
        v-for="f in child && stale ? [] : definitions"
        :key="f.key"
        v-memo="[key, f.key, f.kind, f.required, f.initial, f.options, values[f.key]]"
        class="row"
      >
        <MetricField
          v-if="f.kind === 'number' && !f.options"
          v-slot="{ live }"
          variant="property"
          :label="f.key"
          :short="f.key + (f.required ? ' *' : '')"
          :value="Number(values[f.key] ?? f.initial ?? 0)"
          @preview="previewNumber(f.key, $event)"
          @edit="update(f.key, $event)"
        >
          <InputControl
            type="number"
            :value="live ?? values[f.key] ?? f.initial ?? ''"
            @change="edit(f, $event)"
          />
        </MetricField>
        <label
          v-if="f.kind !== 'number' || f.options"
          class="prop grow min-w-0"
        >
          <span class="truncate">{{ f.key }}{{ f.required ? ' *' : '' }}</span>
          <InputControl
            v-if="f.kind === 'boolean'"
            variant="bare"
            class="justify-self-start"
            type="checkbox"
            :checked="!!(values[f.key] ?? f.initial)"
            @change="edit(f, $event)"
          />
          <SelectControl
            v-if="! (f.kind === 'boolean') && (f.options)"
            :value="values[f.key] ?? f.initial ?? ''"
            @change="edit(f, $event)"
          >
            <option
              v-if="f.initial === undefined"
              value=""
              disabled
            >{{ $t('default') }}</option>
            <option
              v-for="option in f.options"
              :key="option"
              :value="option"
            >
              {{ option }}
            </option>
          </SelectControl>
          <InputControl
            v-if="f.kind === 'string' && !f.options"
            type="text"
            :value="values[f.key] ?? f.initial ?? ''"
            @change="edit(f, $event)"
          />
        </label>
        <ToolButton
          variant="icon"
          class="self-end"
          :tooltip="'Reset ' + f.key"
          :disabled="!(f.key in values)"
          @click="update(f.key)"
        >
          <RotateCcw />
        </ToolButton>
      </div>
      <template v-if="!stale">
        <details
          v-for="field in structured"
          :key="field.name"
          class="min-w-0"
        >
          <summary class="cursor-pointer py-1">
            {{ field.name }}{{ field.shape.required ? ' *' : '' }}
          </summary>
          <p
            v-if="field.locked || !field.supported"
            class="muted"
          >
            {{ field.locked ? $t('dynamicInputs') : $t('unsupportedShape') }}
          </p>
          <template v-if="!field.locked && field.supported">
            <div class="row justify-end">
              <span
                v-if="!child"
                class="muted grow"
              >{{ $t('instanceSample') }}</span>
              <ToolButton
                variant="icon"
                :tooltip="$t('reset') + ' ' + field.name"
                :disabled="!(field.name in values)"
                @click="update(field.name)"
              >
                <RotateCcw />
              </ToolButton>
            </div>
            <StructuredProp
              :shape="field.shape"
              :value="values[field.name] ?? field.initial"
              :label="field.name"
              @edit="update(field.name,$event)"
            />
          </template>
        </details>
        <p
          v-if="unresolved.length"
          class="muted break-words"
        >
          {{ $t('unknownInputs') }} {{ $t('dot') }} {{ unresolved.join(', ') }}
        </p>
      </template>
      <h4 v-if="!child && styleTarget?.element && !stale">
        {{ $t('rootStyles') }}
      </h4>
    </template>
    <ElementEditor
      v-if="styleTarget?.element && !stale && previews.has(key)"
      :key="styleTarget.id"
      :inspect="inspect"
      :project="source.vite"
      :spacing="styleTarget.element.spacing"
      :values="source.nested?.[templateId(styleTarget.id)] ?? {}"
      :text-layer="!!styleTarget.texts.length || !!styleTarget.element.label"
      :scope="styleScope"
      :utilities="styleTarget.element.utilities"
      :overridden-classes="box?.overriddenClasses"
      :important-properties="box?.importantProperties"
      :stylesheet-properties="box?.stylesheetProperties"
      :container="entry?.elements.some((s) => s.id === styleTarget?.id && (s.tree?.close !== undefined || s.element?.forwarded))"
      :style-values="styleTarget.element.style"
      :links="styleTarget.element.links"
      :tokens="{ ...previews.get(key)?.colors, ...overrides }"
      @scope="changeScope"
      @preview-metrics="previewMetrics"
      @edit="(name, value) => updateMany({ [name]: value })"
      @layout="updateMany"
    />
    <p
      v-if="inspect && child?.locked.length"
      class="muted"
    >
      {{ $t('controlledByCode') }} {{ child.locked.join(', ') }}
    </p>
    <ToolButton
      v-if="inspect && !child && source.structure"
      @click="resetTemplate"
    >
      {{ $t('resetTemplateChanges') }}
    </ToolButton>
    <p
      v-if="stale"
      class="error"
    >
      {{ $t('sourceChangedPreviousNestedEditsArePaused') }}
    </p>
    <ToolButton
      v-if="inspect && !child && Object.keys(source.nested ?? {}).length"
      @click="emit('update', { ...source, nested: {} })"
    >
      {{ $t('resetNestedEdits') }}
    </ToolButton>
  </section>
</template>
