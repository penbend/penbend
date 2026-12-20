<script setup lang="ts">
import {
    ArrowLeft,
    ArrowRight,
    Diamond,
    Download,
    File,
    FilePlus2,
    Monitor,
    Smartphone,
    Tablet,
    X,
} from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import {
    type ComponentInputs,
    type Creation,
    creationKey,
    projectFolders,
    reactExtension,
} from '../../core/creation';
import {
    type CreationOption,
    readOptions,
    saveOption,
    unusedNames,
} from '../../core/creationDrafts';
import { copy, type Layer, type Page } from '../../core/model';
import { isReact } from '../../frameworks/adapter.ts';
import { isolate } from '../../frameworks/vue/export';
import {
    DialogSurface,
    InputControl,
    SegmentedControl,
    SelectControl,
    TextareaControl,
    ToolButton,
} from '../../ui';
import { insertionFields, usePageInsertion } from '../interactions/usePageInsertion';
import ImpactFrame from '../preview/ImpactFrame.vue';
import { type Catalog, loadInputs, planCreation, recoverFiles } from '../preview/vite';
import { newCreationForm, restoreCreationForm } from './creationForm';

type Plan = Awaited<ReturnType<typeof planCreation>>;

const props = defineProps<{
    react?: boolean;
    catalog: Catalog;
    page: Page;
    selected?: Layer;
    canvasId: string;
    anchor?: Creation['insert'];
}>();
const emit = defineEmits<{
    close: [];
    recovered: [finished: boolean];
    created: [plan: Plan, design: Creation];
}>();
const project = props.catalog;
const pending = project.pending;
const labels = {
    created: 'Created',
    ready: 'Ready to create',
    missing: 'Missing',
    conflict: 'Changed outside Penbend',
};
const canFinish = pending?.files.every(
    (file) => file.state === 'ready' || file.state === 'created',
);

async function recover(operation: 'finish' | 'release'): Promise<void> {
    if (busy.value || ! pending) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        const result = await recoverFiles(project, operation);

        if (result.finished) {
            try {
                localStorage.removeItem(storageKey);
            } catch {
                /* Browser storage is optional. */
            }
        }

        emit('recovered', result.finished);
    } catch (error) {
        failure.value = String(error);
    } finally {
        busy.value = false;
    }
}

const pages = projectFolders(project.folders, 'page');
const components = projectFolders(project.folders, 'component');
const paths = project.entries.map((entry) => entry.path.slice(project.name.length + 1));
const reactProject = props.anchor
    ? isReact(props.anchor.path)
    : props.react ||
      (! paths.some((path) => path.endsWith('.vue')) &&
          (paths.some(isReact) || !! project.stack?.includes('React')));
const initialExtension = reactProject
    ? (props.anchor?.path.slice(-4) ?? reactExtension(paths))
    : '.vue';
const available = project.entries.filter(
    (entry) =>
        entry.type === 'component' &&
        (reactProject
            ? isReact(entry.path)
            : entry.path.endsWith('.vue') && /(^|\/)components\//i.test(entry.path)),
);
const frames = props.page.nodes.filter((layer) => layer.kind === 'frame');
const chosen = props.selected?.kind === 'frame' ? props.selected : undefined;
const baseKey = browserKey('creation.') + project.id + (reactProject ? '.react' : '');
const storageKey =
    baseKey +
    (props.canvasId === 'playground' ? '' : '.' + props.canvasId) +
    (props.anchor ? '.insertion' : '');
const defaults = { pages, components, paths, initialExtension, chosen };
const form = ref(newCreationForm(defaults));
const extension = computed(() => {
    if (reactProject) {
        if (form.value.extension === '.jsx') {
            return '.jsx';
        }

        return '.tsx';
    }

    return '.vue';
});
const confirming = ref(false);
const sourceView = ref(false);
const {
    insertion,
    layer: targetLayer,
    layers: targetLayers,
    pagePaths,
    chooseLayer,
    choosePage,
    problem: insertionProblem,
    draftProblem,
} = usePageInsertion(project, props.page, form, reactProject);
const inputs = shallowRef<ComponentInputs>();
const inputError = ref('');
const values = ref<Record<string, string | boolean | number>>({});
const slots = ref<Record<string, string>>({});

function toggleProp(name: string, type: string, on: boolean): void {
    if (! on) {
        delete values.value[name];
    } else {
        const fallback = type === 'number' ? 0 : false;
        values.value[name] = type === 'string' ? '' : fallback;
    }
}

function setSlot(name: string, value: string): void {
    if (value) {
        slots.value[name] = value;
    } else {
        delete slots.value[name];
    }
}

function clearInputs(): void {
    values.value = {};
    slots.value = {};
}

const restored = ref(false);
const snapshot = shallowRef<Page>();
const optionsKey = baseKey + '.options';
const options = shallowRef<CreationOption[]>([]);
const label = ref('');
const selectedOption = ref('');
const option = computed(() => options.value.find((option) => option.name === selectedOption.value));
const comparing = shallowRef<{ plan: Plan; name: string; design: Creation }>();
const savedPage = ref(false);
const comparison = computed(() => {
    const preview = file.value?.preview;

    if (! preview) {
        return;
    }

    if (savedPage.value && preview.isPage && plan.value?.baseline) {
        return [
            { label: 'Saved page', doc: plan.value.baseline },
            {
                label: 'With ' + reviewed.value?.component?.split('/').at(-1)?.slice(0, -4),
                doc: preview.document,
            },
        ];
    }

    const other = comparing.value?.plan.files.find(
        (file) => file.preview.isPage === preview.isPage,
    );

    if (comparing.value && other) {
        return [
            { label: currentName.value, doc: preview.document },
            { label: comparing.value.name, doc: other.preview.document },
        ];
    }

    return undefined;
});

function compareSavedPage(): void {
    confirming.value = false;
    ready.value = {};
    savedPage.value = true;
}

const sameKind = computed(() =>
    options.value.filter(
        (option) =>
            option.design.insert?.path === reviewed.value?.insert?.path &&
            !! option.design.page === !! reviewed.value?.page &&
            !! option.design.component === !! reviewed.value?.component,
    ),
);
const currentName = computed(
    () =>
        options.value.find(
            (option) => JSON.stringify(option.design) === JSON.stringify(reviewed.value),
        )?.name || 'Current draft',
);
const snapshotId = 'saved-frame';
const showingSnapshot = computed(() => form.value.frame === snapshotId && !! snapshot.value);
const warning = ref('');

try {
    options.value = readOptions(localStorage.getItem(optionsKey));
} catch {
    /* Browser storage is optional. */
}

function persist(next: CreationOption[]): boolean {
    try {
        const latest = readOptions(localStorage.getItem(optionsKey));

        if (JSON.stringify(latest) !== JSON.stringify(options.value)) {
            throw new Error('Saved versions changed in another window. Reopen New files.');
        }

        localStorage.setItem(optionsKey, JSON.stringify(next));
        options.value = next;
        failure.value = '';

        return true;
    } catch (error) {
        failure.value = 'Could not save versions. ' + String(error);

        return false;
    }
}

function save(): void {
    if (! reviewed.value) {
        return;
    }

    try {
        if (persist(saveOption(options.value, label.value, reviewed.value))) {
            label.value = '';
            selectedOption.value = '';
        }
    } catch (error) {
        failure.value = String(error);
    }
}

function forget(): void {
    if (
        option.value &&
        window.confirm('Delete the saved version “' + option.value.name + '” from this browser?') &&
        persist(options.value.filter((currentOption) => currentOption !== option.value))
    ) {
        selectedOption.value = '';
    }
}

function load(creation: Creation): void {
    const spec = unusedNames(creation, paths);
    warning.value =
        spec.page !== creation.page || spec.component !== creation.component
            ? 'Some names were taken. Suggested new filenames are shown below.'
            : '';
    values.value = copy(spec.values ?? {});
    slots.value = copy(spec.slots ?? {});
    snapshot.value = spec.frame;
    form.value = restoreCreationForm(spec, defaults, snapshotId);
    restored.value = false;
    selectedOption.value = '';
}

async function compare(): Promise<void> {
    if (busy.value || ! option.value) {
        return;
    }

    confirming.value = false;
    busy.value = true;
    failure.value = '';

    try {
        const { name, design: creation } = option.value;
        const design = unusedNames(creation, paths);

        if (design.insert && draftProblem(design.insert.path)) {
            throw new Error(draftProblem(design.insert.path));
        }

        const plan = await planCreation(project, design);
        ready.value = {};
        comparing.value = { plan, name, design };
    } catch (error) {
        failure.value = String(error);
    } finally {
        busy.value = false;
    }
}

function useAlternative(): void {
    const other = comparing.value;

    if (! other) {
        return;
    }

    if (
        ! options.value.some(
            (option) => JSON.stringify(option.design) === JSON.stringify(reviewed.value),
        )
    ) {
        failure.value = 'Save the current draft before switching versions.';

        return;
    }

    load(other.design);
    reviewed.value = other.design;
    plan.value = other.plan;
    ready.value = {};
    comparing.value = undefined;
}

try {
    const raw = localStorage.getItem(storageKey);

    if (raw) {
        const saved = { ...insertionFields(), extension: initialExtension, ...JSON.parse(raw) };

        if (
            Object.keys(form.value).every((key) => typeof saved[key] === 'string') &&
            ['Both', 'Page', 'Component'].includes(saved.mode)
        ) {
            if (saved.frame === snapshotId && saved.snapshot?.nodes?.[0]) {
                snapshot.value = saved.snapshot;
            }

            values.value = saved.values ?? {};
            slots.value = saved.slots ?? {};
            delete saved.slots;
            delete saved.values;
            delete saved.snapshot;
            form.value = saved;
            restored.value = true;
        }
    }
} catch {
    /* Browser storage is optional. */
}

if (props.anchor) {
    const same =
        props.anchor.path === form.value.intoPage &&
        props.anchor.id === form.value.intoLayer &&
        props.anchor.version === form.value.intoVersion;
    form.value.mode = 'Component';

    if (! same) {
        Object.assign(form.value, insertionFields(props.anchor));
    }
}

const hasPage = computed(() => form.value.mode !== 'Component');
const hasComponent = computed(() => form.value.mode !== 'Page');
watch(
    () => form.value.include,
    async (path, _, cleanup) => {
        inputs.value = undefined;
        inputError.value = '';

        if (! path) {
            return;
        }

        let stale = false;
        cleanup(() => (stale = true));

        try {
            const result = await loadInputs(project, path);

            if (! stale) {
                inputs.value = result;
            }
        } catch (error) {
            if (! stale) {
                inputError.value = String(error);
            }
        }
    },
    { immediate: true },
);
const frame = computed(() =>
    hasComponent.value && form.value.frame
        ? frames.find((layer) => layer.id === form.value.frame)
        : undefined,
);
const design = computed<Creation>(() => {
    const {
        heading,
        title,
        description,
        accent,
        pageFolder,
        componentFolder,
        page,
        component,
        include,
    } = form.value;
    const selected = frame.value && isolate(props.page, frame.value.id);
    const canvas =
        hasComponent.value && showingSnapshot.value
            ? copy(snapshot.value!)
            : selected &&
              copy({
                  serial: selected.serial,
                  nodes: selected.nodes,
                  tokens: selected.tokens,
                  metrics: selected.metrics,
              });

    if (canvas) {
        for (const layer of canvas.nodes) {
            if (layer.source) {
                delete layer.source.stylesheet;
            }
        }
    }

    return {
        heading,
        title,
        description,
        accent,
        page: hasPage.value ? pageFolder + '/' + page.trim() + extension.value : undefined,
        component: hasComponent.value
            ? componentFolder + '/' + component.trim() + extension.value
            : undefined,
        include: hasPage.value && include ? include : undefined,
        values:
            hasPage.value && include && Object.keys(values.value).length ? values.value : undefined,
        slots:
            hasPage.value && include && Object.keys(slots.value).length ? slots.value : undefined,
        frame: canvas,
        insert: insertion.value,
    };
});
const problem = computed(() => {
    const formValues = form.value;

    if (insertionProblem.value) {
        return insertionProblem.value;
    }

    if (
        (hasPage.value && ! pages.includes(formValues.pageFolder)) ||
        (hasComponent.value && ! components.includes(formValues.componentFolder))
    ) {
        return 'Choose an existing project folder for each file.';
    }

    if (hasPage.value && formValues.include) {
        if (inputError.value) {
            return inputError.value;
        }

        if (! inputs.value) {
            return 'Reading component inputs…';
        }

        const missing = inputs.value.required.find((key) => ! (key in values.value));

        if (missing) {
            return Object.hasOwn(inputs.value.props, missing)
                ? 'Set the required ' + missing + ' prop.'
                : 'Required prop ' +
                      missing +
                      ' needs an unsupported value. Choose a different component.';
        }
    }

    if (hasComponent.value && formValues.frame && ! showingSnapshot.value && ! frame.value) {
        return 'The original frame is missing. Choose another frame.';
    }

    for (const name of [
        hasPage.value && formValues.page,
        hasComponent.value && formValues.component,
    ]) {
        if (name !== false && ! /^[A-Z][a-zA-Z0-9]*$/.test(name.trim())) {
            return 'Use a name like StudioGuide, without the ' + extension.value + ' extension.';
        }
    }

    for (const path of [design.value.page, design.value.component]) {
        if (path && paths.some((currentPath) => creationKey(path) === creationKey(currentPath))) {
            return path + ' already exists. Choose another name.';
        }
    }

    return '';
});
const busy = ref(false);
const failure = ref('');
const saved = ref(true);
const plan = shallowRef<Plan>();
const reviewed = shallowRef<Creation>();
const active = ref(0);
const width = ref(768);
const ready = ref<Record<number, boolean>>({});
const empty = {};
const file = computed(() => plan.value?.files[active.value]);
const count = computed(() => plan.value?.files.length ?? 0);
const widths = [
    { width: 390, icon: Smartphone },
    { width: 768, icon: Tablet },
    { width: 1440, icon: Monitor },
];
const allReady = computed(() => plan.value?.files.every((_, index) => ready.value[index]));

function close(): void {
    if (! busy.value) {
        emit('close');
    }
}

function reset(): void {
    clearInputs();
    snapshot.value = undefined;
    warning.value = '';
    form.value = newCreationForm(defaults);
    restored.value = false;
    failure.value = '';
}

watch(
    [form, values, slots],
    () => {
        failure.value = '';

        try {
            localStorage.setItem(
                storageKey,
                JSON.stringify({
                    ...form.value,
                    values: values.value,
                    slots: slots.value,
                    snapshot: showingSnapshot.value ? snapshot.value : undefined,
                }),
            );
            saved.value = true;
        } catch {
            saved.value = false;
        }
    },
    { deep: true },
);
watch([active, width, plan], () => {
    confirming.value = false;
    sourceView.value = false;
});
watch([active, plan], () => {
    savedPage.value = false;
});
watch(width, () => {
    ready.value = {};
});

async function review(): Promise<void> {
    if (problem.value || busy.value) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        const spec = copy(design.value);
        const result = await planCreation(project, spec);
        selectedOption.value = '';
        reviewed.value = spec;
        active.value = result.files.length - 1;
        ready.value = {};
        plan.value = result;
    } catch (error) {
        failure.value = String(error);
    } finally {
        busy.value = false;
    }
}

function showSource(): void {
    savedPage.value = false;
    comparing.value = undefined;
    failure.value = '';
}

function back(): void {
    if (busy.value) {
        return;
    }

    comparing.value = undefined;
    plan.value = undefined;
    failure.value = '';
}

async function create(): Promise<void> {
    if (comparison.value) {
        return;
    }

    if (busy.value || ! plan.value?.writable || ! reviewed.value || ! allReady.value) {
        return;
    }

    if (reviewed.value.insert) {
        const reason = draftProblem(reviewed.value.insert.path);

        if (reason) {
            failure.value = reason;

            return;
        }

        if (! confirming.value) {
            confirming.value = true;

            return;
        }

        confirming.value = false;
    }

    busy.value = true;
    failure.value = '';

    try {
        const result = await planCreation(project, reviewed.value, plan.value.fingerprint);

        try {
            localStorage.removeItem(storageKey);
        } catch {
            /* Browser storage is optional. */
        }

        emit('created', result, reviewed.value);
    } catch (error) {
        failure.value = String(error);
    } finally {
        busy.value = false;
    }
}

function download(patch = false): void {
    if (! file.value) {
        return;
    }

    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([patch ? plan.value!.patch : file.value.code], {
            type: 'text/plain;charset=utf-8',
        }),
    );
    link.download = patch ? 'penbend.patch' : file.value.path.split('/').at(-1)!;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
</script>
<template>
  <DialogSurface
    surface="paper"
    modal
    class="new-files"
    :class="{ reviewing: plan }"
    aria-labelledby="create-heading"
    @cancel.prevent="close"
  >
    <header>
      <FilePlus2 />
      <h2 id="create-heading">
        {{
          pending
            ? 'Interrupted creation'
            : plan
              ? reviewed?.insert
                ? 'Review insertion'
                : 'Review new files'
              : reactProject ? 'New React files' : 'New Vue files'
        }}
      </h2>
      <span class="muted">{{ project.name }}</span><ToolButton
        :aria-label="$t('closeNewFiles')"
        :disabled="busy"
        @click="close"
      >
        <X />
      </ToolButton>
    </header>
    <div
      v-if="pending"
      class="settings"
    >
      <p>
        {{ $t('creationStoppedBeforeTheEditorConfirmedTheFull') }}
      </p>
      <div
        v-for="f in pending.files"
        :key="f.path"
        class="recovery-file"
      >
        <code>{{ f.path }}</code><span
          :class="{ error: f.state === 'conflict' || f.state === 'missing' }"
        >{{ labels[f.state] }}</span>
      </div>
      <p :class="canFinish ? 'muted' : 'error'">
        {{
          canFinish
            ? 'Finish checks the original review and creates only missing files.'
            : 'A file is missing or changed. Check the project before starting a new review.'
        }}
      </p>
      <p class="muted">
        {{ $t('releaseRemovesTheRecoveryRecordAndUnusedStaging') }}
      </p>
      <p
        v-if="!project.writable"
        class="error"
      >
        {{ $t('reconnectWithWritesEnabledToRecover') }}
      </p>
    </div>
    <div
      v-if="! (pending) && (!plan)"
      class="settings"
    >
      <div
        v-if="restored"
        class="row justify-between"
      >
        <span class="muted">{{ $t('restoredYourLastDraft') }}</span><ToolButton @click="reset">
          {{ $t('startOver') }}
        </ToolButton>
      </div>
      <div
        v-if="options.length"
        class="versions"
      >
        <SelectControl
          v-model="selectedOption"
          variant="bare"
          :aria-label="$t('savedVersions')"
          :disabled="busy"
        >
          <option value="">
            {{ $t('savedVersions2') }}{{ options.length }})
          </option>
          <option
            v-for="o in options"
            :key="o.name"
            :value="o.name"
          >
            {{ o.name }}
          </option>
        </SelectControl>
        <ToolButton
          :disabled="busy || !option"
          @click="option && load(option.design)"
        >
          {{ $t('loadCopy') }}
        </ToolButton>
        <ToolButton
          v-if="option"
          :disabled="busy"
          @click="forget"
        >
          {{ $t('delete') }}
        </ToolButton>
      </div>
      <p
        v-if="warning"
        class="muted"
      >
        {{ warning }}
      </p>
      <SegmentedControl class="modes">
        <ToolButton
          v-for="mode in ['Page', 'Component', 'Both']"
          :key="mode"
          :disabled="
            busy ||
              (mode !== 'Page' && !components.length) ||
              (mode !== 'Component' && !pages.length)
          "
          :class="{ on: form.mode === mode }"
          :aria-pressed="form.mode === mode"
          @click="form.mode = mode"
        >
          {{ mode === 'Both' ? 'Page + component' : mode }}
        </ToolButton>
      </SegmentedControl>
      <fieldset :disabled="busy">
        <label v-if="reactProject">
          {{ $t('sourceFiles') }}
          <SelectControl
            v-model="form.extension"
            variant="bare"
            :aria-label="$t('sourceFiles')"
          >
            <option
              v-for="format in ['.tsx', '.jsx']"
              :key="format"
              :value="format"
            >
              {{ format === '.tsx' ? 'TypeScript (.tsx)' : 'JavaScript (.jsx)' }}
            </option>
          </SelectControl>
        </label>
        <template v-if="hasPage">
          <div class="paths">
            <label>{{ $t('pageFolder') }}<SelectControl
              v-model="form.pageFolder"
              variant="bare"
              :aria-label="$t('pageFolder')"
            >
              <option
                v-for="p in pages"
                :key="p"
              >{{ p }}</option>
            </SelectControl></label>
            <label>{{ $t('pageName') }}<span class="filename"><InputControl
              v-model="form.page"
              variant="bare"
              :aria-label="$t('pageName')"
              maxlength="80"
            /><span>{{ extension }}</span></span></label>
          </div>
          <label>{{ $t('pageHeading') }}<InputControl
            v-model="form.heading"
            variant="bare"
            maxlength="240"
          /></label>
          <label>{{ $t('existingComponent') }}<SelectControl
            v-model="form.include"
            variant="bare"
            :aria-label="$t('existingComponent')"
            @change="clearInputs"
          >
            <option value="">{{ $t('none') }}</option>
            <option
              v-for="item in available"
              :key="item.path"
              :value="item.path.slice(project.name.length + 1)"
            >
              {{ item.path.slice(project.name.length + 1) }}
            </option>
          </SelectControl></label>
          <details
            v-if="inputs && (Object.keys(inputs.props).length || inputs.slots.length)"
            :open="!!inputs.required.length"
          >
            <summary>{{ reactProject ? 'Component props and children' : $t('componentPropsAndSlots') }}</summary>
            <div
              v-for="(type, key) in inputs.props"
              :key="key"
              class="instance-input"
            >
              <label><InputControl
                variant="bare"
                type="checkbox"
                :aria-label="'Set ' + key"
                :checked="key in values"
                @change="
                  toggleProp(
                    key,
                    type,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />{{ key }}{{ inputs.required.includes(key) ? ' *' : '' }}</label>
              <template v-if="key in values">
                <SelectControl
                  v-if="type === 'boolean'"
                  v-model="values[key]"
                  variant="bare"
                  :aria-label="'Prop ' + key"
                >
                  <option :value="true">
                    {{ $t('true') }}
                  </option>
                  <option :value="false">
                    {{ $t('false') }}
                  </option>
                </SelectControl>
                <InputControl
                  v-if="! (type === 'boolean') && (type === 'number')"
                  v-model.number="values[key]"
                  variant="bare"
                  :aria-label="'Prop ' + key"
                  type="number"
                  step="any"
                />
                <InputControl
                  v-if="! (type === 'boolean') && ! (type === 'number')"
                  v-model="values[key]"
                  variant="bare"
                  :aria-label="'Prop ' + key"
                  maxlength="2000"
                />
              </template>
              <span
                v-if="! (key in values)"
                class="muted"
              >{{
                inputs.required.includes(key) ? 'Required' : 'Use default'
              }}</span>
            </div>
            <div
              v-for="key in inputs.slots"
              :key="'slot-' + key"
              class="instance-input"
            >
              <label>{{ reactProject ? 'Children' : $t('slot') + ' ' + key }}</label>
              <InputControl
                variant="bare"
                :placeholder="$t('useFallback')"
                :aria-label="reactProject ? 'Children' : 'Slot ' + key"
                maxlength="2000"
                :value="slots[key]"
                @input="setSlot(key, ($event.target as HTMLInputElement).value)"
              />
            </div>
          </details>
        </template>
        <hr v-if="hasPage && hasComponent">
        <template v-if="hasComponent">
          <div class="paths">
            <label>{{ $t('componentFolder') }}<SelectControl
              v-model="form.componentFolder"
              variant="bare"
              :aria-label="$t('componentFolder')"
            >
              <option
                v-for="p in components"
                :key="p"
              >{{ p }}</option>
            </SelectControl></label>
            <label>{{ $t('componentName') }}<span class="filename"><InputControl
              v-model="form.component"
              variant="bare"
              :aria-label="$t('componentName')"
              maxlength="80"
            /><span>{{ extension }}</span></span></label>
          </div>
          <label>{{ $t('startFrom') }}<SelectControl
            v-model="form.frame"
            variant="bare"
            :aria-label="$t('startFrom')"
          >
            <option value="">{{ $t('titleAndDescription') }}</option>
            <option
              v-if="snapshot"
              :value="snapshotId"
            >
              {{ $t('savedFrame') }} {{ snapshot.nodes[0].name }}
            </option>
            <option
              v-for="n in frames"
              :key="n.id"
              :value="n.id"
            >
              {{ n.name }} {{ $t('dot') }} {{ n.w }} × {{ n.h }}
            </option>
          </SelectControl></label>
          <p
            v-if="frame || showingSnapshot"
            class="muted"
          >
            {{ $t('textLayerNamesBecomePropsSavedProjectComponents') }}
          </p>
          <div
            v-if="! (frame || showingSnapshot)"
            class="title-color"
          >
            <label>{{ $t('title') }}<InputControl
              v-model="form.title"
              variant="bare"
              maxlength="240"
            /></label>
            <label>{{ $t('fill') }}<InputControl
              v-model="form.accent"
              variant="bare"
              type="color"
            /></label>
          </div>
        </template>
        <label v-if="hasComponent ? !frame && !showingSnapshot : !form.include">{{ $t('description') }}<TextareaControl
          v-model="form.description"
          variant="bare"
          maxlength="2000"
          rows="2"
        />
        </label>
        <template v-if="form.mode === 'Component' && (pagePaths.length || form.intoPage)">
          <hr>
          <label>{{ $t('addToPage') }}<SelectControl
            variant="bare"
            :aria-label="$t('addToPage')"
            :value="form.intoPage"
            @change="choosePage(($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ $t('noneCreateComponentOnly') }}</option>
            <option
              v-for="path in pagePaths"
              :key="path"
              :value="path"
            >
              {{ path }}
            </option>
          </SelectControl></label>
          <div
            v-if="form.intoPage && targetLayers.length"
            class="paths insert-at"
          >
            <label>{{ $t('pageLayer') }}<SelectControl
              variant="bare"
              :aria-label="$t('pageLayer')"
              :value="targetLayer?.id ?? ''"
              @change="chooseLayer(($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ $t('chooseALayer') }}</option>
              <option
                v-for="target in targetLayers"
                :key="target.id"
                :value="target.id"
              >
                {{ target.name }} {{ $t('line3') }} {{ target.line }}
              </option>
            </SelectControl></label>
            <label>{{ $t('position') }}<SelectControl
              v-model="form.placement"
              variant="bare"
              :aria-label="$t('position')"
              :disabled="!targetLayer"
            >
              <option
                v-if="targetLayer?.inside"
                value="inside"
              >{{ $t('insideAtEnd') }}</option>
              <option
                v-if="targetLayer?.sibling"
                value="before"
              >{{ $t('before') }}</option>
              <option
                v-if="targetLayer?.sibling"
                value="after"
              >{{ $t('after') }}</option>
            </SelectControl></label>
          </div>
        </template>
      </fieldset>
      <p
        v-if="insertion && !problem"
        class="muted"
      >
        {{ $t('reviewTheImportAndPlacementIn') }} {{ insertion.path }} {{ $t('beforeUpdatingThePage') }}
      </p>
      <p
        v-if="problem"
        :class="problem === 'Choose a layer on the existing page.' ? 'muted' : 'error'"
        role="alert"
      >
        {{ problem }}
      </p>
      <p
        v-if="!saved"
        class="error"
      >
        {{ $t('browserStorageUnavailableKeepThisWindowOpen') }}
      </p>
      <p class="muted">
        {{ $t('reviewRunsThisProjectSViteConfigurationAnd') }}
      </p>
    </div>
    <template v-if="! (pending) && ! (!plan) && (file)">
      <nav>
        <ToolButton
          v-for="(f, i) in plan.files"
          :key="f.path"
          :aria-pressed="active === i"
          :tooltip="f.path"
          @click="active = i"
        >
          <component :is="f.preview.isPage ? File : Diamond" />{{ f.path.split('/').at(-1) }}
        </ToolButton>
        <ToolButton
          v-if="!comparison"
          class="download"
          @click="download(false)"
        >
          <Download />{{ $t('downloadFile') }}
        </ToolButton>
        <ToolButton
          v-if="!comparison && count > 1"
          :disabled="!allReady"
          @click="download(true)"
        >
          <Download />{{ $t('downloadPatch') }}
        </ToolButton>
      </nav>
      <div class="versions bar">
        <form
          class="versions"
          @submit.prevent="save"
        >
          <InputControl
            v-model="label"
            variant="bare"
            :aria-label="$t('versionName')"
            :placeholder="$t('nameThisVersion')"
            maxlength="48"
          />
          <ToolButton
            type="submit"
            :disabled="busy || !label.trim()"
          >
            {{ $t('saveVersion') }}
          </ToolButton>
        </form>
        <span
          v-if="currentName !== 'Current draft'"
          class="badge"
        >{{ currentName }} {{ $t('saved') }}</span>
        <ToolButton
          v-if="file.patch && plan.baseline && !comparison"
          class="choose"
          :disabled="busy"
          @click="compareSavedPage"
        >
          {{ $t('compareSavedPage') }}
        </ToolButton>
        <div
          v-if="sameKind.length && !comparison"
          class="versions choose"
        >
          <SelectControl
            v-model="selectedOption"
            variant="bare"
            :aria-label="$t('compareWith')"
            :disabled="busy"
          >
            <option value="">
              {{ $t('compareWith2') }}
            </option>
            <option
              v-for="o in sameKind"
              :key="o.name"
              :value="o.name"
            >
              {{ o.name }}
            </option>
          </SelectControl>
          <ToolButton
            :disabled="busy || !option"
            @click="compare"
          >
            {{ busy ? 'Checking…' : 'Compare' }}
          </ToolButton>
        </div>
        <ToolButton
          v-if="comparison"
          class="choose"
          @click="showSource"
        >
          {{ $t('backToSource') }}
        </ToolButton>
      </div>
      <div
        v-if="comparison"
        class="comparison"
      >
        <SegmentedControl>
          <ToolButton
            v-for="size in widths"
            :key="size.width"
            :active="width === size.width"
            @click="width = size.width"
          >
            <component :is="size.icon" />{{ size.width }}
          </ToolButton>
        </SegmentedControl>
        <div class="pair">
          <ImpactFrame
            v-for="(side, i) in comparison"
            :key="i + '-' + width + '-' + active"
            :label="side.label"
            :doc="side.doc"
            :width="width"
            :values="empty"
            standalone
          />
        </div>
      </div>
      <div
        v-if="! (comparison)"
        class="split"
      >
        <div class="source-pane">
          <div>
            <span
              class="badge"
              :class="{ existing: file.patch }"
            >{{
              file.patch ? 'Update' : 'New'
            }}</span>{{ file.path }}
            <ToolButton
              v-if="file.patch"
              class="ml-auto"
              @click="sourceView = !sourceView"
            >
              {{ sourceView ? 'Show changes' : 'Full source' }}
            </ToolButton>
          </div>
          <pre
            v-if="file.patch && !sourceView"
            class="diff"
          ><span
v-for="(line,i) in file.patch.split('\n')"
                 :key="i"
:class="{addition:line.startsWith('+')&&!line.startsWith('+++'),deletion:line.startsWith('-')&&!line.startsWith('---')}"
          >{{ line }}&#10;</span></pre>
          <pre
            v-if="! (file.patch && !sourceView)"
            :key="active"
          >{{ file.code }}</pre>
        </div>
        <div class="preview-pane">
          <SegmentedControl>
            <ToolButton
              v-for="size in widths"
              :key="size.width"
              :active="width === size.width"
              @click="width = size.width"
            >
              <component :is="size.icon" />{{ size.width }}
            </ToolButton>
          </SegmentedControl>
          <div class="preview-scroll">
            <div
              v-for="(f, i) in plan.files"
              :key="f.path + width"
              :class="{ parked: active !== i }"
              :inert="active !== i"
            >
              <ImpactFrame
                :label="f.preview.isPage ? 'Page preview' : 'Component preview'"
                :doc="f.preview.document"
                :width="width"
                :values="empty"
                standalone
                @ready="ready[i] = $event"
              />
            </div>
          </div>
        </div>
      </div>
      <p
        v-if="savedPage"
        class="note muted"
      >
        {{ $t('bothPreviewsUseTheStylesAndDefaultProps') }}
      </p>
      <p
        v-if="! (savedPage) && (comparing)"
        class="note muted"
      >
        {{ $t('bothVersionsUseTheCurrentProjectChooseA') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && (reviewed?.insert && plan.writable)"
        class="note muted"
      >
        {{ $t('create') }} {{ reviewed.component?.split('/').at(-1) }} {{ $t('andUpdate') }} {{ reviewed.insert.path }}{{ $t('thePreviewUsesSavedStylesAndDefaultProps') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && ! (reviewed?.insert && plan.writable) && (plan.writable)"
        class="note muted"
      >
        {{ $t('createAdds') }} {{ count === 1 ? 'this file' : 'both files' }} {{ $t('to') }} {{ project.name }} {{ $t('andPlaces') }} {{ count === 1 ? 'it' : 'them' }} {{ $t('onTheCanvasAFileBasedRouterMay') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && ! (reviewed?.insert && plan.writable) && ! (plan.writable)"
        class="note muted"
      >
        {{ $t('readOnlyProjectYouCanDownloadEachProposed') }}
      </p>
    </template>
    <p
      v-if="failure"
      class="error notice"
      role="alert"
    >
      {{ failure }}
    </p>
    <footer v-if="pending">
      <ToolButton
        :disabled="busy"
        @click="close"
      >
        {{ $t('close') }}
      </ToolButton>
      <ToolButton
        :disabled="busy || !project.writable"
        @click="recover('release')"
      >
        {{ $t('release') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="busy || !project.writable || !canFinish"
        @click="recover('finish')"
      >
        {{ busy ? 'Checking…' : 'Finish creation' }}
      </ToolButton>
    </footer>
    <footer v-if="! (pending) && (savedPage)">
      <ToolButton @click="back">
        <ArrowLeft />{{ $t('editDetails') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        @click="showSource"
      >
        {{ $t('reviewChanges') }}<ArrowRight />
      </ToolButton>
    </footer>
    <footer v-if="! (pending) && ! (savedPage) && (comparing)">
      <ToolButton @click="showSource">
        {{ $t('keep') }} {{ currentName }}
      </ToolButton>
      <ToolButton
        variant="primary"
        @click="useAlternative"
      >
        {{ $t('review') }} {{ comparing.name }}
      </ToolButton>
    </footer>
    <footer v-if="! (pending) && ! (savedPage) && ! (comparing) && (confirming && reviewed?.insert)">
      <ToolButton @click="confirming = false">
        {{ $t('cancel') }}
      </ToolButton>
      <span class="muted">{{ $t('updateTheExistingPageOnDiskAndClear') }}</span>
      <ToolButton
        variant="primary"
        :disabled="busy || !allReady"
        @click="create"
      >
        {{ $t('confirmInsertion') }}
      </ToolButton>
    </footer>
    <footer v-if="! (pending) && ! (savedPage) && ! (comparing) && ! (confirming && reviewed?.insert)">
      <ToolButton
        :disabled="busy"
        @click="plan ? back() : close()"
      >
        <ArrowLeft v-if="plan" />{{ plan ? 'Edit details' : 'Close' }}
      </ToolButton>
      <span
        v-if="plan && !allReady && !busy"
        role="status"
        class="muted"
      >{{ $t('waitingFor') }}
        {{
          plan.files
            .filter((_, i) => !ready[i])
            .map((f) => f.path.split('/').at(-1))
            .join(', ')
        }}</span>
      <span
        v-if="busy"
        class="muted"
      >{{
        plan ? 'Rechecking files…' : 'Compiling previews…'
      }}</span>
      <ToolButton
        v-if="!plan"
        variant="primary"
        :disabled="busy || !!problem"
        @click="review"
      >
        {{ $t('buildReview') }}<ArrowRight />
      </ToolButton>
      <ToolButton
        v-if="! (!plan) && (plan.writable)"
        variant="primary"
        :disabled="busy || !allReady"
        @click="create"
      >
        <template v-if="reviewed?.insert">
          {{ $t('createAndInsert') }}
        </template>
        <template v-if="! (reviewed?.insert)">
          {{ $t('create') }} {{ count }} {{ count === 1 ? 'file' : 'files' }}
        </template>
      </ToolButton>
    </footer>
  </DialogSurface>
</template>
<style scoped>
.badge.existing {
    color: #334e80;
    background: #e6edf9;
}
.diff span {
    display: block;
    min-height: 1.55em;
}
.diff .addition {
    background: #dff4e6;
    color: #124a35;
}
.diff .deletion {
    background: #ffe5e2;
    color: #772517;
}
.source-pane button {
    white-space: nowrap;
}
.new-files {
    padding: 0;
    width: min(510px, 95vw);
    max-width: 95vw;
    max-height: 94dvh;
}
.new-files[open] {
    display: flex;
    flex-direction: column;
}
.reviewing {
    width: min(1200px, 96vw);
    height: min(820px, 93dvh);
}
header,
footer,
nav {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding: 13px 20px;
    flex-wrap: wrap;
}
header {
    border-bottom: 1px solid var(--edge);
}
h2 {
    font-size: 16px;
    font-weight: 600;
}
header button,
.download {
    margin-left: auto;
}
.settings {
    display: grid;
    gap: 17px;
    padding: 20px;
    overflow: auto;
    min-height: 0;
}
.recovery-file {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    background: #f4f4f5;
    padding: 12px;
    gap: 8px;
    border-radius: 6px;
    overflow-wrap: anywhere;
}
fieldset {
    display: grid;
    gap: 14px;
    min-width: 0;
}
details {
    border-radius: 8px;
    background: #f6f6f7;
    padding: 11px 12px;
}
summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
}
.instance-input {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    margin-top: 8px;
    gap: 7px;
    min-height: 26px;
}
.instance-input label {
    align-items: center;
    flex-direction: row;
    overflow-wrap: anywhere;
}
.instance-input input[type='checkbox'] {
    width: 14px;
    min-height: 14px;
}
.instance-input select,
.instance-input input:not([type='checkbox']) {
    background: white;
}
.paths,
.title-color {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}
.title-color {
    grid-template-columns: 1fr 58px;
}
label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: #56565c;
    font-size: 12px;
    min-width: 0;
}
input,
select,
textarea,
.filename {
    color: #222;
    border-radius: 6px;
    border: 1px solid #dcdce0;
    background: #fafafa;
    font-size: 13px;
    min-height: 34px;
    padding: 6px 9px;
    width: 100%;
    min-width: 0;
}
input[type='color'] {
    padding: 4px;
    cursor: pointer;
}
textarea {
    resize: vertical;
    min-height: 50px;
}
.filename {
    display: flex;
    align-items: center;
    padding: 0 10px 0 0;
    color: #888;
}
.filename input {
    border: 0;
    background: transparent;
    min-height: 32px;
}
hr {
    margin: 2px 0;
    border-color: var(--edge);
}
.tabs {
    padding: 3px;
    display: flex;
}
.tabs button {
    flex: 1;
}
.modes button:last-child {
    flex: 1.55;
}
nav {
    padding: 12px 18px;
}
nav button[aria-pressed='true'] {
    background: #ededee;
    font-weight: 500;
}

.versions {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
.versions button {
    white-space: nowrap;
    flex-shrink: 0;
}
.versions.bar {
    padding: 9px 20px;
    flex-wrap: wrap;
    border-top: 1px solid var(--edge);
}
.bar input,
.bar select {
    width: 180px;
}
.choose {
    margin-left: auto;
}
.bar .badge {
    max-width: 180px;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
}
.comparison {
    flex: 1;
    background: #eeeeef;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 15px;
    padding: 14px 20px 0;
}
.comparison .tabs {
    align-self: center;
    background: #e2e2e4;
}
.pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    overflow: auto;
    padding: 2px 2px 10px;
    overflow-wrap: anywhere;
}
@media (max-width: 800px) {
    .pair {
        grid-template-columns: minmax(0, 1fr);
    }
    .choose {
        margin-left: 0;
    }
}
.split {
    min-height: 0;
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.32fr);
    border-block: 1px solid var(--edge);
}
.source-pane,
.preview-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
}
.source-pane > div {
    padding: 18px 20px;
    display: flex;
    align-items: center;
    gap: 9px;
    color: #56565e;
    overflow-wrap: anywhere;
}
.badge {
    color: #21624c;
    background: #e1f3eb;
    border-radius: 5px;
    padding: 3px 7px;
    font-size: 11px;
}
pre {
    margin: 0;
    padding: 3px 20px 20px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
    overflow: auto;
    font:
        12px/1.65 ui-monospace,
        monospace;
    color: #2d3f39;
}
.preview-pane {
    background: #eeeeef;
    padding: 14px 18px 0;
    gap: 12px;
}
.preview-pane .tabs {
    align-self: center;
    background: #e2e2e4;
}
.preview-pane .tabs button {
    padding-inline: 13px;
}
.parked {
    position: absolute;
    inset: 2px;
    overflow: hidden;
    pointer-events: none;
    opacity: 0;
}
.preview-scroll {
    position: relative;
    overflow: auto;
    flex: 1;
    padding: 2px 2px 10px;
}
.note,
.notice {
    padding: 12px 20px;
}
.notice {
    overflow: auto;
    max-height: 115px;
    overflow-wrap: anywhere;
}
footer {
    border-top: 1px solid var(--edge);
}
footer button:first-child {
    margin-right: auto;
}
@media (max-width: 800px) {
    .split {
        display: flex;
        flex-direction: column;
        overflow: auto;
    }
    .preview-pane {
        order: -1;
        min-height: 370px;
    }
    .source-pane {
        min-height: 320px;
    }
    .paths {
        grid-template-columns: 1fr;
    }
    .modes {
        height: auto;
        flex-wrap: wrap;
    }
}
</style>
