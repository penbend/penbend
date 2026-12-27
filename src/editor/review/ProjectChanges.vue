<script setup lang="ts">
import { Diamond, Download, Files, X } from '@lucide/vue';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';

import { copy, type Layer, type Page, themeKey } from '../../core/model';
import { reviewColors } from '../../core/theme';
import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter';
import { type NestedValues, patchEntry } from '../../frameworks/shared/nested';
import { createdComponents } from '../../frameworks/shared/structure';
import {
    ColorSwatch,
    DialogSurface,
    InputControl,
    SegmentedControl,
    SelectControl,
    ToolButton,
} from '../controls';
import { newFonts } from '../fonts/project';
import {
    fileKey,
    keyFor,
    needsStyles,
    previewFor,
    previews,
    sourceChanges,
} from '../preview/session';
import {
    type ChangeInput,
    type CombinedDrafts,
    combineDrafts,
    ReviewConflict,
    sketchDrafts,
} from '../preview/vite';
import ImageFiles from './_ImageFiles.vue';
import { choices, type ReviewChoices, themeFor } from './choices';
import { rebaseOperations } from './operations';
import { type PartialReview, reviewOperations } from './partialReview';
import PreviewFrame from './PreviewFrame.vue';
import { rebaseDrafts, templateConflict } from './rebase';
import { useReviewFrames } from './useReviewFrames';

import type { Preview } from '../preview/session';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{
    drafts: Layer[];
    page: Page;
    initial?: string;
    preferred?: string;
    reviewInstance: (draft: Layer, saved: Page) => ReviewFrame;
}>();
const emit = defineEmits<{
    close: [];
    export: [];
    review: [id: string, edits: NestedValues];
    applied: [page: Page, updates: Preview[], css: boolean];
}>();

const excluded = ref<Record<string, string[]>>({});

interface Option {
    input?: ChangeInput;
    reason?: string;
    // The classes of the component are not there yet.
    waiting?: boolean;
    changes?: ReviewChoices;
}

function toggle(layer: string, id: string): void {
    const list = excluded.value[layer] ?? [];
    excluded.value[layer] = list.includes(id) ? list.filter((key) => key !== id) : [...list, id];
}

function prepare(layer: Layer): Option {
    const source = layer.source!;
    const base = previews.get(keyFor(source));
    const draft = previewFor(source);

    if (layer.definitionVersion && layer.definitionVersion !== base?.version) {
        return { reason: 'Shared source changed. Reconnect and verify the component.' };
    }

    if (! base?.version || ! draft?.entry) {
        return { reason: 'Reconnect this draft to review it.' };
    }

    try {
        const changes = choices(layer, excluded.value[layer.id]);
        const edits = changes.edits;
        const expected = patchEntry(draft.entry, edits).code;

        if (! changes.items.length) {
            return { reason: 'No source changes.' };
        }

        return {
            changes,
            input: {
                base,
                expected,
                proposal: {
                    version: base.version,
                    edits,
                    structure: source.structure && { ...source.structure, reviewed: draft.version },
                },
            },
        };
    } catch (error) {
        // The project can read the classes of this component after its layers.
        return needsStyles(draft) ? { waiting: true } : { reason: errorMessage(error) };
    }
}

const groups = computed(() => {
    const map = new Map<string, Layer[]>();

    for (const currentLayer of props.drafts) {
        const key = fileKey(currentLayer.source!);

        if (! map.has(key)) {
            map.set(key, []);
        }

        map.get(key)!.push(currentLayer);
    }

    return [...map.values()].map((layers) => ({
        path: layers[0].source!.path,
        options: layers.map((layer) => ({ layer, ...prepare(layer) })),
    }));
});
const selection = ref(
    groups.value.map((file, index) => {
        const preferred = file.options.find(
            (option) => option.input && option.layer.id === (props.initial ?? props.preferred),
        );

        return (
            preferred?.layer.id ??
            (index < 6 ? file.options.find((option) => option.input)?.layer.id : '') ??
            ''
        );
    }),
);
// A change that was not ready at the start is part of the review as soon as it is.
const undecided = new Set([...groups.value.keys()].filter((index) => ! selection.value[index]));
watch(groups, (files) => {
    for (const index of undecided) {
        const option = files[index]?.options.find(({ input }) => input);

        if (option && index < 6) {
            selection.value[index] = option.layer.id;
            undecided.delete(index);
        }
    }
});
const selected = computed(() =>
    groups.value.flatMap((file, index) =>
        file.options.filter(
            (option) => option.layer.id === selection.value[index] && option.changes?.count,
        ),
    ),
);
const project = computed(() => {
    const source = selected.value[0]?.layer.source ?? props.drafts[0]?.source;

    return source && themeKey(source);
});
const theme = computed(() => themeFor(project.value));
const overrides = computed(() => props.page.viteTokens?.[project.value ?? ''] ?? {});
const colors = computed(() => (theme.value ? reviewColors(theme.value, overrides.value) : []));
const selectedTokens = ref(
    colors.value.filter((color) => ! color.reason).map((color) => color.name),
);
const fonts = computed(() => [
    ...new Set(
        selected.value.flatMap((option) =>
            newFonts({ ...option.layer.source!, nested: option.changes!.edits }),
        ),
    ),
]);
const importFonts = ref(true);
const themeProposal = computed(() => {
    const edits = Object.fromEntries(
        colors.value
            .filter((color) => ! color.reason && selectedTokens.value.includes(color.name))
            .map((color) => [color.name, color.value]),
    );

    const imports = importFonts.value ? fonts.value : [];

    if (theme.value && (Object.keys(edits).length || imports.length)) {
        return {
            path: theme.value.path,
            version: theme.value.version,
            edits,
            ...(imports.length ? { fonts: imports } : {}),
        };
    }

    return undefined;
});
const total = computed(
    () =>
        selected.value.length +
        Number(!! themeProposal.value) +
        new Set(
            selected.value.flatMap(({ layer, changes }) => {
                const structure = layer.source?.structure;

                if (! structure || ! changes) {
                    return [];
                }

                const steps = changes.checked.map((index) => structure.steps[index]);

                return createdComponents({ ...structure, steps }).map((file) => file.path);
            }),
        ).size,
);
const changeCount = computed(
    () =>
        selected.value.reduce((sum, option) => sum + option.changes!.count, 0) +
        Object.keys(themeProposal.value?.edits ?? {}).length +
        Number(!! themeProposal.value?.fonts?.length),
);
// The path of a changed file without a preview.
const otherPath = ref<string>();
const confirming = ref(false);
const applying = ref(false);
const blocked = computed(() => {
    for (const option of selected.value) {
        const draft = previewFor(option.layer.source!);

        if (! draft?.entry) {
            return 'Reconnect before applying.';
        }

        const reason = templateConflict(props.page, option.layer, draft.entry);

        if (reason) {
            return reason;
        }
    }

    return '';
});
const stale = computed(
    () => selected.value.find(({ layer }) => sourceChanges.has(keyFor(layer.source!)))?.layer,
);
const result = shallowRef<
    Awaited<ReturnType<typeof combineDrafts>> & {
        inputs: ChangeInput[];
        subsets: (PartialReview | undefined)[];
    }
>();
// The folder of these images can change, so keep the list while the review builds again.
const images = shallowRef<string[]>([]);
const retry = ref(0);
const error = ref('');
const activePath = ref<string>();
const width = ref<number>();
const diff = ref(false);
const index = computed(() =>
    Math.max(0, result.value?.files.findIndex((file) => file.path === activePath.value) ?? 0),
);
const active = computed(() => result.value?.files[index.value]);
// combineDrafts verifies the selected files in order, followed by newly
// created dependencies. New files have no canvas instance of their own.
const instances = computed(() =>
    selected.value.map(({ layer }) => props.reviewInstance(layer, props.page)),
);

function originalWidth(index: number): number {
    return instances.value[index]?.width ?? 768;
}

const widths = computed(() => [...new Set([originalWidth(index.value), 390, 768, 1440])]);
const canApply = computed(() => result.value && ! result.value.patchOnly);
const partial = computed(() => selected.value.some((option) => option.changes?.partial));
// A text can be in another file only, so its component does not change.
const destination = computed(() => {
    const { files = [], others = [] } = result.value ?? {};
    const changed = [...files.filter((file) => file.patch), ...others];

    return changed.length === 1 ? changed[0].path.split('/').at(-1) : changed.length + ' files';
});

function showFile(path: string): void {
    if (otherPath.value) {
        diff.value = false;
    }

    otherPath.value = undefined;
    activePath.value = path;
}

function showOther(path: string): void {
    otherPath.value = path;
    diff.value = true;
}

const other = computed(() => result.value?.others.find((file) => file.path === otherPath.value));
const patch = computed(() => (other.value ?? active.value)?.patch ?? '');
// Tell the user which visible changes stay behind.
const unsaved = computed(() => [
    ...new Set(props.page.nodes.flatMap((layer) => Object.values(layer.source?.itemLabels ?? {}))),
]);

function newComponents(path: string): {
    preview: Preview;
    path: string;
    patch: string;
    created: boolean;
    related: string[];
    doc: string;
}[] {
    const files = result.value?.files ?? [];
    const parent = files.find((file) => file.preview.source.path === path);

    return files.filter((file) => file.created && parent?.related.includes(file.path));
}

const {
    allReady,
    waiting,
    failed,
    report,
    reset: resetFrames,
} = useReviewFrames(() => result.value?.files.map((file) => file.path));
watch(width, () => {
    resetFrames();
    confirming.value = false;
});
// The complete build did not check the changes on screen yet.
const checking = ref(false);
const ready = computed(() => allReady.value && ! checking.value);

// Keep the file that is open, or start with the one that the person came from.
function choose(plan: CombinedDrafts): void {
    if (! plan.files.some((file) => file.path === activePath.value)) {
        const initial = selected.value.findIndex(({ layer }) => layer.id === props.initial);
        activePath.value = plan.files[Math.max(0, initial)].path;
    }

    if (
        ! checking.value &&
        otherPath.value &&
        ! plan.others.some((file) => file.path === otherPath.value)
    ) {
        diff.value = false;
        otherPath.value = undefined;
    }
}

// Invalidate the previous patch immediately, but coalesce rapid checkbox changes.
watch(
    [selected, themeProposal, retry, stale],
    ([drafts, theme], previous, cleanup) => {
        if (applying.value) {
            return;
        }

        confirming.value = false;
        result.value = undefined;
        checking.value = false;
        error.value = '';
        resetFrames();

        if (stale.value || ! drafts.length || total.value > 6) {
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;
        const timer = window.setTimeout(
            async () => {
                try {
                    const items: ChangeInput[] = [];
                    const subsets: (PartialReview | undefined)[] = [];

                    for (const { layer, input, changes } of drafts) {
                        if (signal.aborted) {
                            return;
                        }

                        if (! changes!.partial) {
                            items.push(input!);
                            subsets.push(undefined);
                            continue;
                        }

                        const source = layer.source!;
                        const subset = await reviewOperations(
                            input!.base,
                            previewFor(source)!.entry!,
                            source.structure!.steps,
                            changes!.checked,
                            changes!.edits,
                        );
                        items.push({
                            base: input!.base,
                            proposal: subset.proposal,
                            expected: subset.expected,
                        });
                        subsets.push(subset);
                    }

                    const sketch = theme
                        ? undefined
                        : await sketchDrafts(items, signal).catch(() => undefined);

                    if (signal.aborted) {
                        return;
                    }

                    if (sketch) {
                        checking.value = true;
                        choose(sketch);
                        result.value = { ...sketch, inputs: items, subsets };
                    }

                    const plan = await combineDrafts(items, undefined, theme, signal);

                    if (signal.aborted) {
                        return;
                    }

                    checking.value = false;
                    choose(plan);

                    // The same code gives the same picture, so a page that works does not load again.
                    if (sketch && ! failed.value) {
                        plan.files.forEach((file, index) => (file.doc = sketch.files[index].doc));
                    } else if (sketch) {
                        result.value = undefined;
                        resetFrames();
                        await nextTick();
                    }

                    result.value = { ...plan, inputs: items, subsets };
                    images.value = plan.images;
                } catch (currentError) {
                    if (! signal.aborted) {
                        checking.value = false;
                        result.value = undefined;
                        error.value = errorMessage(currentError);
                    }
                }
            },
            previous.length ? 200 : 0,
        );
        cleanup(() => {
            window.clearTimeout(timer);
            controller.abort();
        });
    },
    { immediate: true },
);

async function apply(): Promise<void> {
    const plan = result.value;

    if (
        ! plan?.fingerprint ||
        plan.patchOnly ||
        ! ready.value ||
        applying.value ||
        ! confirming.value ||
        blocked.value
    ) {
        return;
    }

    confirming.value = false;
    applying.value = true;
    error.value = '';

    try {
        const next = copy(props.page);
        const drafts = plan.inputs;

        for (const [index, currentOption] of selected.value.entries()) {
            const previous = previewFor(currentOption.layer.source!)!;
            const preview = plan.files[index].preview;
            const subset = plan.subsets[index];
            const pending =
                subset &&
                rebaseOperations(subset.plan, subset.subset, preview.entry!, previous.entry!);

            rebaseDrafts(
                next,
                currentOption.layer.id,
                currentOption.changes!.edits,
                previous.entry!,
                preview.entry!,
                preview.version,
                previous.version,
                undefined,
                pending,
            );
        }

        // Unchecked pages keep their insertion steps but now import the saved definition.
        for (const currentLayer of next.nodes) {
            if (currentLayer.source?.vite !== drafts[0]?.base.source.vite) {
                continue;
            }

            for (const step of currentLayer.source?.structure?.steps ?? []) {
                if (
                    step.kind === 'component' &&
                    step.frame &&
                    plan.files.some((file) => file.created && file.path === step.path)
                ) {
                    delete step.frame;
                }
            }
        }

        const css = themeProposal.value;
        const written = await combineDrafts(drafts, plan.fingerprint, css);
        const pending = next.viteTokens?.[project.value!];

        if (css && pending) {
            for (const name of Object.keys(css.edits)) {
                delete pending[name];
            }

            if (! Object.keys(pending).length) {
                delete next.viteTokens![project.value!];
            }
        }

        emit(
            'applied',
            next,
            written.files.map((file) => file.preview),
            !! css,
        );
    } catch (currentError) {
        result.value = undefined;

        if (
            currentError instanceof ReviewConflict &&
            ! plan.others.length &&
            ! plan.files.some((file) => file.created) &&
            selected.value.length === 1 &&
            ! partial.value
        ) {
            const option = selected.value[0];
            emit('review', option.layer.id, option.changes!.edits);

            return;
        }

        error.value = errorMessage(currentError);
    } finally {
        applying.value = false;
    }
}

function close(): void {
    if (! applying.value) {
        emit('close');
    }
}

function download(): void {
    if (! result.value || ! ready.value) {
        return;
    }

    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([result.value.patch], { type: 'text/plain;charset=utf-8' }),
    );
    link.download = 'penbend.patch';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
</script>
<template>
  <DialogSurface
    modal
    class="project-changes"
    aria-labelledby="change-title"
    @cancel.prevent="close"
  >
    <header>
      <Files />
      <h2 id="change-title">
        {{ $t('projectChanges') }}
      </h2>
      <ToolButton
        v-if="initial"
        :disabled="applying"
        @click="emit('export')"
      >
        {{ drafts.some(d => d.source && isReact(d.source.path)) ? 'Export React' : $t('exportVue') }}
      </ToolButton>
      <ToolButton
        :aria-label="$t('closeProjectChanges')"
        :disabled="applying"
        @click="close"
      >
        <X />
      </ToolButton>
    </header>
    <div
      class="body"
    >
      <aside>
        <h3>{{ $t('sourceFiles') }}</h3>
        <p v-if="groups.some((g) => g.options.length > 1)">
          {{ $t('chooseOneDraftPerFileLinkedWidthsCount') }}
        </p>
        <fieldset
          v-for="(g, i) in groups"
          :key="g.path"
          :disabled="applying"
        >
          <label v-if="groups.length > 1"><InputControl
            variant="bare"
            type="checkbox"
            :aria-label="g.path"
            :checked="!!selection[i]"
            :disabled="!g.options.some((o) => o.input)"
            @change="
              selection[i] = selection[i]
                ? ''
                : g.options.find((o) => o.input)!.layer.id
            "
          />{{ g.path.split('/').at(-1) }}</label>
          <p>{{ g.path }}</p>
          <template
            v-for="option in g.options"
            :key="option.layer.id"
          >
            <template v-if="selection[i] === option.layer.id">
              <label
                v-for="item in option.changes?.items"
                :key="item.id"
                class="change"
              >
                <InputControl
                  type="checkbox"
                  variant="bare"
                  :checked="!excluded[option.layer.id]?.includes(item.id)"
                  @change="toggle(option.layer.id, item.id)"
                />
                <span>
                  <template v-if="item.operation">{{ $t('operations.' + item.operation) }} </template>
                  {{ item.name }}
                  <code v-if="item.value">{{ item.value }}</code>
                </span>
              </label>
            </template>
          </template>
          <p
            v-for="file in newComponents(g.path)"
            :key="file.path"
            class="addition"
          >
            + {{ file.path.split('/').at(-1) }} {{ $t('new') }}
          </p>
          <SelectControl
            v-if="g.options.length > 1"
            v-model="selection[i]"
            variant="bare"
            :aria-label="$t('chooseDraftForName', { name: g.path })"
          >
            <option value="">
              {{ $t('exclude') }}
            </option>
            <option
              v-for="o in g.options"
              :key="o.layer.id"
              :disabled="!o.input"
              :value="o.layer.id"
            >
              {{ o.layer.name }} {{ $t('dot') }} {{ o.layer.id }}
            </option>
          </SelectControl>
          <p
            v-for="o in g.options.filter((o) => o.waiting)"
            :key="o.layer.id"
            role="status"
          >
            {{ $t('readingClasses', { name: o.layer.name }) }}
          </p>
          <p
            v-for="o in g.options.filter((o) => o.reason)"
            :key="o.layer.id"
          >
            {{ o.layer.name }} {{ $t('dot') }} {{ o.reason }}
          </p>
        </fieldset>
        <fieldset
          v-if="fonts.length"
          :disabled="applying"
        >
          <label v-if="theme">
            <InputControl
              v-model="importFonts"
              variant="bare"
              type="checkbox"
            />
            {{ $t('importGoogleFonts') }}
          </label>
          <p>{{ fonts.join(', ') }}</p>
          <p>{{ theme && importFonts ? theme.path : $t('loadFontsInProject') }}</p>
        </fieldset>
        <fieldset
          v-if="Object.keys(overrides).length"
          :disabled="applying"
        >
          <h3>{{ theme?.path ?? 'Theme colors' }}</h3>
          <p v-if="!theme">
            {{ $t('refreshProjectPreviewsToIncludeColors') }}
          </p>
          <template
            v-for="color in colors"
            :key="color.name"
          >
            <label class="token"><InputControl
                                   v-model="selectedTokens"
                                   variant="bare"
                                   type="checkbox"
                                   :value="color.name"
                                   :disabled="!!color.reason"
                                 />
              <ColorSwatch
                :color="color.value"
                :size="14"
              />{{ color.name }}</label>
            <p>{{ color.reason || color.previous + ' → ' + color.value }}</p>
          </template>
        </fieldset>
        <fieldset
          v-if="images.length"
          :disabled="applying"
        >
          <h3>{{ $t('newImages') }}</h3>
          <ImageFiles
            :paths="images"
            :project="project"
            :drafts="drafts"
            @move="result = undefined"
            @moved="retry++"
          />
        </fieldset>
        <fieldset v-if="unsaved.length">
          <h3>{{ $t('notSavedToCode') }}</h3>
          <p
            v-for="text in unsaved"
            :key="text"
          >
            {{ text }}
          </p>
        </fieldset>
        <p>
          {{ $t('canvasReviewInputs') }}
        </p>
      </aside>
      <main :inert="applying">
        <template v-if="result && active">
          <nav>
            <ToolButton
              v-for="(file, i) in result.files"
              :key="file.path"
              :aria-pressed="!other && index === i"
              @click="showFile(file.path)"
            >
              <Diamond />{{
                file.path.split('/').at(-1)
              }}
            </ToolButton>
            <ToolButton
              v-for="file in result.others"
              :key="file.path"
              :aria-pressed="other === file"
              @click="showOther(file.path)"
            >
              {{ file.path.split('/').at(-1) }}
            </ToolButton>
            <ToolButton
              v-if="!other"
              class="switch"
              @click="diff = !diff"
            >
              {{ diff ? 'Show preview' : 'Show patch' }}
            </ToolButton>
          </nav>
          <div
            v-if="!diff"
            class="tools"
          >
            <span v-if="active.related.length">{{
              'Includes ' + active.related.map((p) => p.split('/').at(-1)).join(', ')
            }}</span>
            <SegmentedControl v-if="!diff">
              <ToolButton
                v-for="size in widths"
                :key="size"
                :active="(width ?? originalWidth(index)) === size"
                @click="width = size"
              >
                {{ size }}
              </ToolButton>
            </SegmentedControl>
          </div>
          <div
            class="viewport"
            :class="{ parked: diff }"
            :inert="diff"
          >
            <div
              v-for="(file, i) in result.files"
              :key="file.path + width"
              class="standalone"
              :class="{ parked: i !== index }"
              :inert="i !== index"
            >
              <PreviewFrame
                :label="file.path"
                :doc="file.doc"
                :width="width ?? originalWidth(i)"
                :instance="instances[i]"
                component-preview
                @ready="(done, problem) => report(i, done, problem)"
              />
            </div>
          </div>
          <p
            v-if="other && !other.path.endsWith('.css')"
            class="muted px-5 pt-4"
          >
            {{ $t('sharedText') }}
          </p>
          <pre
            v-if="diff"
          ><span
            v-for="(line, i) in patch.split('\n')"
            :key="i"
            :class="{ del: line.startsWith('-'), add: line.startsWith('+') }"
          >{{ line }}&#10;</span></pre>
        </template>
        <div
          v-if="!result"
          class="center"
          role="status"
        >
          <p
            v-if="stale && partial"
            role="alert"
          >
            {{ $t('sourceChangedSubset') }}
          </p>
          <div
            v-if="stale && !partial"
            role="alert"
          >
            <p>{{ stale.name }} {{ $t('dot') }} {{ $t('draftPreserved') }}</p>
            <ToolButton
              v-if="!createdComponents(stale.source?.structure).length"
              @click="emit('review', stale.id, selected.find(o => o.layer.id === stale?.id)!.changes!.edits)"
            >
              {{ $t('resolveSource') }}
            </ToolButton>
          </div>
          <p
            v-if="error"
            class="error"
          >
            {{ error }}
          </p>
          <ToolButton
            v-if="error"
            @click="retry ++"
          >
            {{ $t('retry') }}
          </ToolButton>
          <p v-if="!error && !selected.length">
            {{ $t('chooseFilesForPreview') }}
          </p>
          <p
            v-if="!error && total > 6"
            class="error"
          >
            {{ $t('selectUpToSixFiles') }}
          </p>
          <p v-if="!stale && !error && selected.length && total <= 6">
            {{ $t('updatingPreview') }}
          </p>
        </div>
      </main>
    </div>
    <footer
      v-if="confirming"
      class="confirm"
    >
      <span>{{ $t('applyChangesTo') }} {{ destination }} {{ $t('onDiskAndClearCanvasUndoHistoryThis') }}</span>
      <ToolButton @click="confirming = false">
        {{ $t('cancel') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="!ready || !!blocked"
        @click="apply"
      >
        {{ $t('confirmUpdate') }}
      </ToolButton>
    </footer>
    <footer v-if="! (confirming) && (applying)">
      <span role="status">{{ $t('recheckingThePreviewAndUpdatingTheSelectedFiles') }}</span>
    </footer>
    <footer v-if="! (confirming) && ! (applying)">
      <span v-if="result && !allReady">{{ $t('waitingFor') }} {{ waiting }}</span>
      <span
        v-if="allReady && checking"
        role="status"
      >{{ $t('checkingBuild') }}</span>
      <span
        v-if="ready && blocked"
        class="error"
      >{{ blocked }}</span>
      <span
        v-if="ready && !blocked && failed"
        class="error"
        role="status"
      >{{ $t('previewsFailed', { files: failed }) }}</span>
      <span v-if="ready && !blocked && !failed">
        {{ canApply && result?.files.some((f) => f.created)
          ? $t('applyingCreatesTheNewComponentsAndUpdatesThe')
          : canApply ? $t('onlyCheckedFilesWillChange') : $t('downloadAPatchWithoutWritingToTheProject') }}
      </span>
      <ToolButton
        :disabled="!ready"
        @click="download"
      >
        <Download />{{ $t('downloadPatch') }}
      </ToolButton>
      <ToolButton
        v-if="canApply"
        variant="primary"
        :disabled="!ready || !!blocked"
        @click="confirming = true"
      >
        {{ $t('applySelection', { count: changeCount, destination }, changeCount) }}
      </ToolButton>
    </footer>
  </DialogSurface>
</template>
<style scoped>
dialog {
    padding: 0;
    width: min(1140px, 96vw);
    height: min(820px, 92dvh);
}
dialog[open],
main {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
header,
footer,
.tools,
nav {
    display: flex;
    align-items: center;
    padding: 14px 20px;
    gap: 8px;
    flex-wrap: wrap;
}
h2 {
    font-size: 16px;
    font-weight: 600;
}
header button:first-of-type,
.switch,
.tabs {
    margin-left: auto;
}
.body {
    display: grid;
    grid-template-columns: 278px minmax(0, 1fr);
    flex: 1;
    min-height: 0;
    border-block: 1px solid var(--divider);
}
aside {
    padding: 20px;
    overflow: auto;
}
.addition {
    color: var(--success-ui);
    font-weight: 500;
}
h3 {
    font-size: 14px;
    font-weight: 600;
}
p,
footer span,
.tools span {
    color: var(--subtle-ui);
    font-size: 12px;
    line-height: 1.55;
    overflow-wrap: anywhere;
}
p {
    margin-top: 6px;
}
fieldset {
    padding: 17px 0;
    border-bottom: 1px solid var(--divider);
}
.token {
    margin-top: 12px;
}
label {
    display: flex;
    gap: 8px;
    align-items: center;
    overflow-wrap: anywhere;
    font-weight: 500;
}
select {
    max-width: 100%;
    margin-top: 8px;
}
main {
    background: var(--worktop);
    position: relative;
}
nav {
    background: var(--chrome);
    border-bottom: 1px solid var(--divider);
    padding-block: 10px;
}
nav button[aria-pressed='true'] {
    background: var(--active);
    font-weight: 500;
}
.center {
    margin: auto;
    padding: 32px;
}
.error {
    color: var(--warning);
}
.tabs {
    display: flex;
    padding: 3px;
    background: var(--surface);
}
.tabs button {
    padding-inline: 13px;
    color: var(--subtle-ui);
}
.tabs button.on {
    background: var(--active);
    color: var(--ink-ui);
}
.viewport {
    --preview-ink: var(--ink-ui);
    --preview-label: var(--surface);
    --preview-muted: var(--subtle-ui);
    position: relative;
    overflow: auto;
    flex: 1;
    padding: 2px 20px 20px;
}
.standalone {
    display: grid;
    min-height: 100%;
}
.parked {
    position: absolute;
    inset: 2px;
    overflow: hidden;
    pointer-events: none;
    opacity: 0;
}
pre {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    background: var(--worktop);
    user-select: text;
    overflow: auto;
    padding: 20px;
    font:
        12px/1.65 ui-monospace,
        monospace;
    flex: 1;
}
.add {
    background: color-mix(in srgb, var(--success-ui) 20%, transparent);
}
.del {
    background: color-mix(in srgb, var(--warning) 20%, transparent);
}
footer {
    justify-content: flex-end;
}
.change {
    margin-top: 8px;
    min-height: 24px;
}
.change code {
    display: block;
    color: var(--subtle-ui);
    font-size: 11px;
}
footer span {
    flex: 1;
    min-width: 170px;
    margin-right: auto;
}
@media (max-width: 760px) {
    .body {
        grid-template-columns: 1fr;
        grid-template-rows: 33% 1fr;
    }
    .viewport {
        padding: 10px;
    }
}
</style>
