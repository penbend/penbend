<script setup lang="ts">
import {
    Box,
    Braces,
    Code2,
    CornerDownRight,
    FileCode,
    FolderOpen,
    RotateCcw,
    Wind,
    X,
} from '@lucide/vue';
import { computed, nextTick, provide, ref, shallowRef, toRaw, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { editText, textName, textTarget, type TextTarget } from '../../core/directText';
import { hasArea } from '../../core/geometry';
import { editInstance, editSlot, templateId } from '../../core/instanceChanges';
import { accepts, type PropShape } from '../../core/propShape';
import { activeBreakpoint } from '../../core/utilities';
import { targets } from '../../frameworks/shared/nested';
import {
    DecimalInput,
    type DropdownItem,
    InputControl,
    MetricField,
    SelectControl,
    tailwindColors,
    ToolButton,
} from '../controls';
import {
    type ChildView,
    childViews,
    type Field,
    fields,
    fieldsKey,
    inputsOf,
    keyFor,
    layerName,
    previewFor,
    previews,
    restoring,
    slotInitial,
} from '../preview/session';
import { previewsOption } from '../review/optionPreview';
import BoxModel from './_BoxModel.vue';
import ControlledProps from './_ControlledProps.vue';
import SourceView from './_SourceView.vue';
import StructuredProp from './_StructuredProp.vue';
import { editStyles, inspectionFrames, useBoxModel } from './boxModel';
import ElementEditor from './ElementEditor.vue';

import type { Instance, PropValue } from '../../core/model';

const props = defineProps<{
    owner?: string;
    filledSlots?: string[];
    source: Instance;
    overrides?: Record<string, string>;
    child?: ChildView;
    scope?: string;
    shared?: boolean;
    responsive?: boolean;
    trying?: boolean;
    // The host can put another picture in this image.
    replaceable?: boolean;
}>();
const emit = defineEmits<{
    chooseImage: [];
    resetSlot: [name: string];
    scope: [name: string];
    update: [source: Instance];
    preview: [source?: Instance];
    browse: [];
}>();
const key = computed(() => keyFor(props.source));
provide(
    tailwindColors,
    computed(() => previews.get(key.value)?.palette ?? {}),
);
const definitions = computed(() => props.child?.fields ?? fields.get(fieldsKey(props.source)));
const values = computed(() =>
    props.child ? (props.source.nested?.[templateId(props.child.id)] ?? {}) : props.source.values,
);
const entry = computed(() => previewFor(props.source)?.entry);
// A component instance has two editing targets. Its props belong to the
// instance, while styles belong to the single, rendered template root.
const renderedTarget = computed(() => {
    if (props.child) {
        return props.child;
    }

    if (! props.owner) {
        return undefined;
    }

    const roots = childViews
        .get(props.owner)
        ?.filter((site) => site.element?.depth === 0 && ! site.slot && hasArea(site));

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

// The design can already have another text for the image.
const picture = computed(() => {
    const current = styleTarget.value?.element?.picture;
    const alt = props.source.nested?.[templateId(styleTarget.value?.id ?? '')]?.alt;

    return current && typeof alt === 'string' ? { ...current, alt } : current;
});

const { t } = useI18n();

type Tool =
    'viewCss' | 'viewSource' | 'inspectBox' | 'inheritedStyles' | 'editClasses' | 'editInline';

const activeTool = ref<Tool>();
const heading = useTemplateRef('heading');
const previewState = ref('');

watch([key, () => props.owner, () => props.child?.id], () => {
    activeTool.value = undefined;
});
watch(
    () => [props.owner, styleTarget.value?.id, activeTool.value],
    (current, previous) => {
        if (current.some((item, index) => item !== previous[index])) {
            previewState.value = '';
        }
    },
);

watch(
    [
        previewState,
        () => styleTarget.value && inspectionFrames.get(toRaw(styleTarget.value)),
        () => styleTarget.value?.id,
    ],
    ([state, frame, id], _previous, cleanup) => {
        if (state && frame && id) {
            frame.contentWindow?.postMessage({ action: 'preview-state', state, id }, '*');
            cleanup(() =>
                frame.contentWindow?.postMessage({ action: 'preview-state', state: '' }, '*'),
            );
        }
    },
    { flush: 'post' },
);

function previewMetrics(changes?: Record<string, string | undefined>): void {
    pickerTarget.value = previewsOption.value ? styleTarget.value : undefined;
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

    return Object.keys(slots).length ? slots : undefined;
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

// The same list as the canvas. A prop of a child already has its own field, and a prop that the
// code sets is in the list of these props.
const texts = computed(() => {
    const child = props.child;
    const own = props.shared ? undefined : (fields.get(fieldsKey(props.source)) ?? []);

    return (child?.texts ?? []).flatMap((hit) => {
        const target = textTarget(child!, hit, own);
        const isListed =
            target?.scope === 'item' &&
            child!.controlled.some((field) => hit.key === '$attr-' + field.key);

        return target && target.scope !== 'nested' && ! isListed ? [target] : [];
    });
});
const controlled = computed(() =>
    (props.child?.controlled ?? []).filter(
        (field) => ! texts.value.some((text) => text.key === '$attr-' + field.key),
    ),
);

function changeText(target: TextTarget, event?: Event): void {
    const input = event?.target as HTMLInputElement | undefined;
    const value = input?.value.trim();

    if (input && ! value) {
        input.value = target.value;

        return;
    }

    try {
        emit('update', editText(props.source, target, value, entry.value && targets(entry.value)));
    } catch (error) {
        if (! input) {
            throw error;
        }

        input.setCustomValidity((error as Error).message);
        input.reportValidity();
        input.value = target.value;
    }
}

function isChanged({ scope, field, initial, value }: TextTarget): boolean {
    return scope === 'instance' ? field in props.source.values : value !== initial;
}

const targetSite = computed(() =>
    entry.value?.sites.find((site) => site.id === templateId(props.child?.id ?? '')),
);
const schema = computed(() =>
    props.child ? targetSite.value?.schema : inputsOf(props.source)?.schema,
);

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

interface StructuredField {
    name: string;
    shape: PropShape;
    initial?: PropValue;
}

const propGroups = computed(() => {
    const editable: StructuredField[] = [];
    const setInCode = new Set(props.child?.locked);
    const unsupported: string[] = [];
    const unresolved: string[] = [];

    for (const [name, shape] of Object.entries(schema.value ?? {})) {
        if (setInCode.has(name)) {
            continue;
        }

        if (
            shape.kind === 'unknown' &&
            name !== 'children' &&
            ! definitions.value?.some((field) => field.key === name)
        ) {
            unresolved.push(name);
        }

        if (shape.kind !== 'object' && shape.kind !== 'array') {
            continue;
        }

        const attribute = targetSite.value?.attrs.find((item) => item.key === name);

        if (attribute && (attribute.locked || ! accepts(shape, attribute.literal))) {
            setInCode.add(name);
        } else if (! supported(shape)) {
            unsupported.push(name);
        } else {
            editable.push({ name, shape, initial: attribute?.literal ?? shape.initial });
        }
    }

    return {
        editable,
        readOnly: [
            { label: 'dynamicInputs', names: [...setInCode] },
            { label: 'unsupportedShape', names: unsupported },
            { label: 'unknownInputs', names: unresolved },
        ].filter((group) => group.names.length),
    };
});

// The code sets every prop, and none of them has a name or a value to show.
const isSetInCode = computed(() => {
    const { child } = props;

    if (! child || child.element || child.fields.length || child.controlled.length) {
        return false;
    }

    return (
        ! texts.value.length &&
        ! propGroups.value.editable.length &&
        (!! targetSite.value?.spread || child.locked.some((name) => name !== 'key'))
    );
});

const authoredStyle = computed(() => {
    const id = templateId(styleTarget.value?.id ?? '');

    return entry.value?.elements.find((site) => site.id === id)?.element?.style?.value;
});

const stale = computed(
    () =>
        entry.value &&
        Object.keys(props.source.nested ?? {}).some(
            (id) => ! targets(entry.value!).some((site) => site.id === id),
        ),
);

const box = useBoxModel(
    () => (! stale.value && previews.has(key.value) ? styleTarget.value : undefined),
    () => ({
        source: props.source,
        authored: authoredStyle.value,
        tokens: props.overrides,
        isTrying: props.trying,
    }),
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

const canStyle = computed(
    () => !! styleTarget.value?.element && ! stale.value && previews.has(key.value),
);
const tools = computed<DropdownItem[]>(() => {
    const items: DropdownItem[] = [];

    function add(name: Tool, icon: DropdownItem['icon'], separator = false): void {
        items.push({
            label: t(name),
            icon,
            separator: separator || ! items.length,
            action: () => {
                activeTool.value = name;
                void nextTick(() => heading.value?.scrollIntoView({ block: 'nearest' }));
            },
        });
    }

    if (
        entry.value ||
        propGroups.value.readOnly.length ||
        props.source.structure ||
        props.source.nested
    ) {
        add('viewSource', FileCode);
    }

    if (box.value) {
        if (box.value.rules.length) {
            add('viewCss', Braces);
        }

        add('inspectBox', Box);

        if (box.value.rules.some((rule) => rule.fromParent && ! rule.spacing && ! rule.overridden)) {
            add('inheritedStyles', CornerDownRight);
        }
    }

    if (canStyle.value) {
        add('editInline', Code2, true);

        if (styleTarget.value?.element?.utilities?.length) {
            add('editClasses', Wind);
        }
    }

    return items;
});

const method = computed(() => {
    if (activeTool.value === 'editClasses') {
        return 'tailwind';
    }

    return activeTool.value === 'editInline' ? 'inline' : undefined;
});

defineExpose({ tools, activeTool });

function updateMany(changes: Record<string, PropValue | undefined>): void {
    const target = styleTarget.value;

    if (target) {
        emit('update', editStyles(props.source, target, changes));
    }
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
        const value = input.value ? Number(input.value) : NaN;
        update(field.key, Number.isFinite(value) ? value : undefined);
    } else {
        update(field.key, field.kind === 'boolean' ? input.checked : input.value);
    }
}
</script>
<template>
  <section class="instance">
    <div
      ref="heading"
      class="row scroll-mt-12"
    >
      <h4
        v-if="activeTool"
        class="grow"
      >
        {{ $t(activeTool) }}
      </h4>
      <ToolButton
        v-if="activeTool"
        variant="icon"
        :tooltip="$t('closeDetails')"
        @click="activeTool = undefined"
      >
        <X />
      </ToolButton>
      <template v-if="!activeTool">
        <h4 class="grow truncate">
          {{ child ? layerName(child) : 'Properties' }}
        </h4>
        <span
          v-if="!child?.element && definitions?.length && !shared"
          class="muted"
          :data-tooltip="$t('overridesStayWithThisDraftAndItsLinked')"
        >{{ $t('instance') }}</span>
        <span
          v-if="shared"
          class="muted"
          :data-tooltip="$t('editsAffectAllUsesOfThisComponentIn')"
        >{{ $t('shared') }}</span>
        <ToolButton
          variant="icon"
          :tooltip="source.path + (child ? ' · line ' + child.line : '')"
          :aria-label="$t('browseSourceInProjectLibrary')"
          @click="emit('browse')"
        >
          <FolderOpen />
        </ToolButton>
      </template>
    </div>
    <BoxModel
      v-if="box && (activeTool === 'inspectBox' || activeTool === 'viewCss' || activeTool === 'inheritedStyles')"
      :tool="activeTool"
      :box="box"
      :source="source"
      :component="!styleTarget?.element"
    />
    <template v-if="!activeTool">
      <span
        v-if="child?.slot"
        class="muted truncate"
        :data-tooltip="source.path"
      >{{ $t('slot') }} {{ child.slot }}</span>
      <template v-if="outlets">
        <h4>{{ $t('slots') }}</h4>
        <div
          v-for="(initial, name) in outlets"
          :key="name"
          v-memo="[owner, initial, source.slots?.[name], filledSlots?.includes(name)]"
          class="row"
          :data-outlet="name"
          :data-owner="owner"
          :data-tooltip="$t('dropALayerIntoThisSlot')"
        >
          <label class="prop grow min-w-0">
            <span
              class="truncate"
              :data-tooltip="name"
            >{{
              name === 'default' ? 'Default' : name
            }}</span>
            <InputControl
              type="text"
              maxlength="2000"
              :aria-label="$t('slotLabel', { name: name === 'default' ? $t('default') : name })"
              :value="source.slots?.[name] ?? initial"
              :placeholder="$t('addText')"
              @change="setSlot(name, initial, $event.target as HTMLInputElement)"
              @keydown.esc.stop="cancelSlot($event, source.slots?.[name] ?? initial)"
            />
          </label>
          <ToolButton
            variant="icon"
            :tooltip="$t('resetNamedSlot', { name: name })"
            :disabled="!filledSlots?.includes(name) && source.slots?.[name] === undefined"
            @click="
              filledSlots?.includes(name) ? emit('resetSlot', name) : setSlot(name, initial)
            "
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <h4 v-if="definitions?.length || propGroups.editable.length">
          {{ $t('props') }}
        </h4>
      </template>
      <!-- Re-measuring the iframe must not rewrite uncommitted input values. -->
      <div
        v-for="target in stale ? [] : texts"
        :key="target.id + target.key"
        v-memo="[target.id, target.field, target.value, target.initial, target.reason, values]"
      >
        <div class="row">
          <label class="prop grow min-w-0">
            <span class="truncate">{{ textName(target, !!child?.element) }}</span>
            <InputControl
              type="text"
              maxlength="2000"
              :value="target.value"
              :disabled="shared && target.scope === 'item'"
              @input="($event.target as HTMLInputElement).setCustomValidity('')"
              @change="changeText(target, $event)"
            />
          </label>
          <ToolButton
            variant="icon"
            class="self-end"
            :tooltip="$t('resetText')"
            :disabled="!isChanged(target)"
            @click="changeText(target)"
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <p
          v-if="target.reason"
          class="muted"
        >
          {{ $t('textReason.' + target.reason) }}
        </p>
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
          <DecimalInput
            :value="String(live ?? values[f.key] ?? f.initial ?? '')"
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
          :tooltip="$t('resetName', { name: f.key })"
          :disabled="!(f.key in values)"
          @click="update(f.key)"
        >
          <RotateCcw />
        </ToolButton>
      </div>
      <template v-if="!stale">
        <details
          v-for="field in propGroups.editable"
          :key="field.name"
          class="min-w-0"
        >
          <summary class="cursor-pointer py-1">
            {{ field.name }}{{ field.shape.required ? ' *' : '' }}
          </summary>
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
            @edit="update(field.name, $event)"
          />
        </details>
      </template>
      <ControlledProps
        v-if="controlled.length && !stale"
        :path="source.path"
        :fields="controlled"
      />
      <p
        v-if="child?.origin"
        class="muted break-words"
      >
        {{ $t('fromPackage', { name: child.name, origin: child.origin }) }}
      </p>
      <p
        v-if="isSetInCode && !child?.origin && !stale"
        class="muted"
      >
        {{ $t('propsInCode') }}
      </p>
      <h4 v-if="!child && styleTarget?.element && !stale">
        {{ $t('rootStyles') }}
      </h4>
    </template>
    <ElementEditor
      v-if="styleTarget?.element && canStyle && (!activeTool || method)"
      :key="styleTarget.id"
      :method="method"
      :spacing="styleTarget.element.spacing"
      :values="source.nested?.[templateId(styleTarget.id)] ?? {}"
      :scope="styleScope"
      :utilities="styleTarget.element.utilities"
      :class-styles="styleTarget.element.classStyles"
      :unplaced="styleTarget.element.unplaced"
      :box="box"
      :overridden-classes="box?.overriddenClasses"
      :important-properties="box?.importantProperties"
      :stylesheet-properties="box?.stylesheetProperties"
      :style-values="styleTarget.element.style"
      :links="styleTarget.element.links"
      :tokens="{ ...previews.get(key)?.colors, ...overrides }"
      :measures="previewFor(source)?.measures"
      :authored="authoredStyle"
      :state="previewState"
      :picture="picture"
      :replaceable="replaceable"
      @choose-image="emit('chooseImage')"
      @inline="activeTool = 'editInline'"
      @state="previewState = $event"
      @scope="changeScope"
      @preview-metrics="previewMetrics"
      @edit="(name, value) => updateMany({ [name]: value })"
      @layout="updateMany"
    />
    <SourceView
      v-if="activeTool === 'viewSource'"
      :path="source.path"
      :line="child?.line"
      :source="entry?.source"
    />
    <p
      v-if="activeTool === 'viewSource' && child?.repeated"
      class="muted"
    >
      {{ $t('repeatScope') }}
    </p>
    <template v-if="activeTool === 'viewSource' && !stale">
      <p
        v-for="group in propGroups.readOnly"
        :key="group.label"
        class="muted break-words"
      >
        {{ $t(group.label) }} {{ $t('dot') }} {{ group.names.join(', ') }}
      </p>
    </template>
    <ToolButton
      v-if="activeTool === 'viewSource' && !child && source.structure"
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
      v-if="activeTool === 'viewSource' && !child && Object.keys(source.nested ?? {}).length"
      @click="emit('update', { ...source, nested: {} })"
    >
      {{ $t('resetNestedEdits') }}
    </ToolButton>
  </section>
</template>
