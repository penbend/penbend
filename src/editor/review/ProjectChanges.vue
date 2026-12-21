<script setup lang="ts">
import { Diamond, Download, File, Files, X } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';

import { copy, type Layer, type Page } from '../../core/model';
import { projectTheme, reviewColors } from '../../core/theme';
import { isReact } from '../../frameworks/adapter';
import { patchEntry } from '../../frameworks/shared/nested';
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
import { keyFor, previewFor, previews, sourceChanges } from '../preview/session';
import { type ChangeInput, combineDrafts } from '../preview/vite';
import ImpactFrame from './ImpactFrame.vue';
import { rebaseDrafts, templateConflict } from './rebase';

import type { Preview } from '../preview/session';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{
    drafts: Layer[];
    page: Page;
    initial?: string;
    preferred?: string;
    reviewInstance: (draft: Layer) => ReviewFrame;
}>();
const emit = defineEmits<{
    close: [];
    export: [];
    review: [id: string];
    applied: [page: Page, updates: Preview[], css: boolean];
}>();

function prepare(layer: Layer): { input?: ChangeInput; reason?: string } {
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
        const edits = source.nested ?? {};
        const expected = patchEntry(draft.entry, edits).code;

        if (expected === base.entry?.source) {
            return { reason: 'No source changes.' };
        }

        return {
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
        return { reason: String(error) };
    }
}

const groups = computed(() => {
    const map = new Map<string, Layer[]>();

    for (const currentLayer of props.drafts) {
        const key = keyFor(currentLayer.source!);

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
const selected = computed(() =>
    groups.value.flatMap((file, index) =>
        file.options.filter((option) => option.layer.id === selection.value[index] && option.input),
    ),
);
const project = computed(
    () => selected.value[0]?.layer.source?.vite ?? props.drafts[0]?.source?.vite,
);
const theme = computed(() => {
    const active = [...previews.values()].filter(
        (preview) => preview.source.vite === project.value,
    );

    return projectTheme(active).theme;
});
const overrides = computed(() => props.page.viteTokens?.[project.value ?? ''] ?? {});
const colors = computed(() => (theme.value ? reviewColors(theme.value, overrides.value) : []));
const selectedTokens = ref(
    colors.value.filter((color) => ! color.reason).map((color) => color.name),
);
const fonts = computed(() => [
    ...new Set(selected.value.flatMap((option) => newFonts(option.layer.source))),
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
            selected.value.flatMap((option) =>
                createdComponents(option.layer.source?.structure).map((file) => file.path),
            ),
        ).size,
);
const showCSS = ref(false);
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
const result = shallowRef<Awaited<ReturnType<typeof combineDrafts>>>();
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
const instances = computed(() => selected.value.map(({ layer }) => props.reviewInstance(layer)));

function originalWidth(index: number): number {
    return instances.value[index]?.width ?? 768;
}

const widths = computed(() => [...new Set([originalWidth(index.value), 390, 768, 1440])]);
const includesDrawing = computed(() =>
    selected.value.some((option) => createdComponents(option.layer.source?.structure).length),
);
const single = computed(
    () =>
        props.drafts.length === 1 &&
        !! selected.value.length &&
        ! includesDrawing.value &&
        ! fonts.value.length &&
        ! Object.keys(overrides.value).length,
);
const canApply = computed(
    () =>
        result.value?.writable &&
        (!! result.value.stylesheet ||
            selected.value.length > 1 ||
            includesDrawing.value ||
            !! props.initial ||
            !! selected.value[0]?.layer.definitionVersion),
);
const fileCount = computed(() => {
    const count = (result.value?.files.length ?? 0) + Number(!! result.value?.stylesheet);

    return count + (count === 1 ? ' file' : ' files');
});

function showFile(index?: number): void {
    if (index !== undefined) {
        activePath.value = result.value?.files[index].path;
    }

    if (showCSS.value || index === undefined) {
        diff.value = index === undefined;
    }

    showCSS.value = index === undefined;
}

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

const ready = ref<Record<number, boolean>>({});
const allReady = computed(() => result.value?.files.every((_, index) => ready.value[index]));
watch(width, () => {
    ready.value = {};
    confirming.value = false;
});
// Invalidate the previous patch immediately, but coalesce rapid checkbox changes.
watch(
    [selected, themeProposal, retry, stale],
    ([drafts, theme], previous, cleanup) => {
        if (applying.value) {
            return;
        }

        confirming.value = false;
        result.value = undefined;
        error.value = '';
        ready.value = {};

        if (stale.value || ! drafts.length || total.value > 6) {
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;
        const timer = window.setTimeout(
            async () => {
                try {
                    const items = drafts.map((draft) => draft.input!);
                    const plan = await combineDrafts(items, undefined, theme, signal);

                    if (signal.aborted) {
                        return;
                    }

                    if (! plan.files.some((file) => file.path === activePath.value)) {
                        const initial = drafts.findIndex(({ layer }) => layer.id === props.initial);
                        const first =
                            initial >= 0
                                ? initial
                                : Math.max(
                                      0,
                                      items.findIndex((change) => change.base.isPage),
                                  );
                        activePath.value = plan.files[first].path;
                    }

                    if (showCSS.value && ! plan.stylesheet) {
                        diff.value = false;
                        showCSS.value = false;
                    }

                    result.value = plan;
                } catch (currentError) {
                    if (! signal.aborted) {
                        error.value = String(currentError);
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
        ! plan?.writable ||
        ! plan.fingerprint ||
        ! allReady.value ||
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
        const drafts = selected.value.map((option) => option.input!);

        for (const [index, currentOption] of selected.value.entries()) {
            const previous = previewFor(currentOption.layer.source!)!;
            const preview = plan.files[index].preview;
            rebaseDrafts(
                next,
                currentOption.layer.id,
                drafts[index].proposal.edits,
                previous.entry!,
                preview.entry!,
                preview.version,
                previous.version,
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
        error.value = String(currentError);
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
    if (! result.value || ! allReady.value) {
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
    surface="chrome"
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
      :class="{ single }"
    >
      <aside v-if="!single">
        <h3>{{ $t('sourceFiles') }}</h3>
        <p v-if="groups.some((g) => g.options.length > 1)">
          {{ $t('chooseOneDraftPerFileLinkedWidthsCount') }}
        </p>
        <fieldset
          v-for="(g, i) in groups"
          :key="g.path"
          :disabled="applying"
        >
          <label><InputControl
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
            :aria-label="'Choose draft for ' + g.path"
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
        <p>
          {{ $t('canvasReviewInputs') }}
        </p>
      </aside>
      <main :inert="applying">
        <template v-if="result && active">
          <nav v-if="!single">
            <ToolButton
              v-for="(file, i) in result.files"
              :key="file.path"
              :aria-pressed="!showCSS && index === i"
              @click="showFile(i)"
            >
              <component :is="file.preview.isPage ? File : Diamond" />{{
                file.path.split('/').at(-1)
              }}
            </ToolButton>
            <ToolButton
              v-if="result.stylesheet"
              :aria-pressed="showCSS"
              @click="showFile()"
            >
              {{ result.stylesheet.path.split('/').at(-1) }}
            </ToolButton>
            <ToolButton
              v-if="!showCSS"
              class="switch"
              @click="diff = !diff"
            >
              {{ diff ? 'Show preview' : 'Show patch' }}
            </ToolButton>
          </nav>
          <div
            v-if="!diff || single"
            class="tools"
          >
            <ToolButton
              v-if="single"
              @click="diff = !diff"
            >
              {{ diff ? 'Show preview' : 'Show patch' }}
            </ToolButton>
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
              :class="{ parked: i !== index, standalone: !file.preview.isPage }"
              :inert="i !== index"
            >
              <ImpactFrame
                :label="file.path"
                :doc="file.doc"
                :width="width ?? originalWidth(i)"
                :instance="instances[i]"
                :component-preview="!file.preview.isPage"
                standalone
                @ready="ready[i] = $event"
              />
            </div>
          </div>
          <pre
            v-if="diff"
          ><span
v-for="(line,i) in (showCSS ? result.stylesheet?.patch??'' : active.patch).split('\n')"
                 :key="i"
:class="{del:line.startsWith('-'),add:line.startsWith('+')}"
          >{{ line }}&#10;</span></pre>
        </template>
        <div
          v-if="!result"
          class="center"
          role="status"
        >
          <div
            v-if="stale"
            role="alert"
          >
            <p>{{ stale.name }} {{ $t('dot') }} {{ $t('draftPreserved') }}</p>
            <ToolButton
              v-if="!createdComponents(stale.source?.structure).length"
              @click="emit('review', stale.id)"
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
      <span>{{ $t('applyChangesTo') }} {{ fileCount }} {{ $t('onDiskAndClearCanvasUndoHistoryThis') }}</span>
      <ToolButton @click="confirming = false">
        {{ $t('cancel') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="!allReady || !!blocked"
        @click="apply"
      >
        {{ $t('confirmUpdate') }}
      </ToolButton>
    </footer>
    <footer v-if="! (confirming) && (applying)">
      <span role="status">{{ $t('recheckingThePreviewAndUpdatingTheSelectedFiles') }}</span>
    </footer>
    <footer v-if="! (confirming) && ! (applying)">
      <span v-if="result && !allReady">{{ $t('waitingFor') }}
        {{ result.files.filter((_, i) => !ready[i]).map((f) => f.path.split('/').at(-1)).join(', ') }}
      </span>
      <span
        v-if="allReady && blocked"
        class="error"
      >{{ blocked }}</span>
      <span v-if="allReady && !blocked">
        {{ result?.writable && result.files.some((f) => f.created)
          ? $t('applyingCreatesTheNewComponentsAndUpdatesThe')
          : single ? $t('canvasReviewInputs') : canApply ? $t('onlyCheckedFilesWillChange') : $t('downloadAPatchWithoutWritingToTheProject') }}
      </span>
      <ToolButton
        v-if="
          active &&
            !showCSS &&
            !fonts.length &&
            !selected[index]?.layer.definitionVersion &&
            selected[index]?.input?.base.writable &&
            !createdComponents(selected[index].layer.source?.structure).length
        "
        @click="emit('review', selected[index].layer.id)"
      >
        {{ $t('reviewThisFileAlone') }}
      </ToolButton>
      <ToolButton
        :disabled="!allReady"
        @click="download"
      >
        <Download />{{ $t('downloadPatch') }}
      </ToolButton>
      <ToolButton
        v-if="canApply"
        variant="primary"
        :disabled="!allReady || !!blocked"
        @click="confirming = true"
      >
        {{ $t('apply') }} {{ fileCount }}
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
.body.single {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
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
