<script setup lang="ts">
import { Copy, Download, X } from '@lucide/vue';
import { computed, ref } from 'vue';

import { creationName, reactExtension } from '../../core/creation';
import { forExport, type Layer, type Page } from '../../core/model';
import { exportSelection } from '../../core/selectionEdits';
import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter.ts';
import { exportReact } from '../../frameworks/react/export.ts';
import { exportPath, isolate } from '../../frameworks/shared/export';
import { patchEntry } from '../../frameworks/shared/nested';
import { patchDiff } from '../../frameworks/shared/structure';
import { exportVue } from '../../frameworks/vue/export';
import { DialogSurface, SegmentedControl, ToolButton } from '../controls';
import { keyFor, previewFor, previews } from '../preview/session';
import { localCatalog } from '../preview/vite';
import ImageFiles from './_ImageFiles.vue';
import ReviewDiff from './_ReviewDiff.vue';

const props = defineProps<{
    react?: boolean;
    canvasName: string;
    page: Page;
    frame?: Layer;
    active: string;
    selection: string[];
}>();
const emit = defineEmits<{ close: []; review: [id: string] }>();
const multiple = props.selection.length > 1;
const component = ref(multiple || !! props.frame);
const exportingSelection = computed(() => multiple && component.value);
const page = computed(() =>
    exportingSelection.value ? exportSelection(props.page, props.selection) : props.page,
);
const target = computed(() => (component.value && ! multiple ? props.frame?.id : undefined));
const data = computed(() => isolate(forExport(page.value), target.value));
const group = props.page.nodes.find((layer) => layer.id === props.active)?.linked;
const selected = ref(
    group ? props.page.nodes.find((layer) => layer.linked === group)!.id : props.active,
);
const drafts = computed(() =>
    data.value.nodes.flatMap((layer) => {
        if (
            ! layer.source ||
            (! layer.source.structure && ! Object.keys(layer.source.nested ?? {}).length)
        ) {
            return [];
        }

        const preview = previewFor(layer.source);
        const entry = preview?.entry;
        const path = exportPath(layer);
        const info = {
            preview,
            id: layer.id,
            path,
            original: layer.source.path,
            name: path.split('/').at(-1)!,
            images: preview?.images ?? [],
            project: layer.source.vite,
        };

        try {
            if (! entry) {
                throw new Error(
                    'Reconnect ' + layer.source.path + ' in Project library to export this draft.',
                );
            }

            const patch = patchEntry(entry, layer.source.nested ?? {});

            if (layer.source.structure) {
                patch.changes = patchDiff(previews.get(keyFor(layer.source))!.entry!.source, patch);
            }

            return [{ ...info, ...patch, error: '' }];
        } catch (error) {
            return [{ ...info, code: '', changes: [], files: [], error: errorMessage(error) }];
        }
    }),
);
const current = computed(
    () => drafts.value.find((draft) => draft.id === selected.value) ?? drafts.value[0],
);
const wrapper = ref(multiple);
const showDraft = computed(() => ! wrapper.value && current.value);
const extension = computed(() => {
    const paths = data.value.nodes.flatMap((layer) => (layer.source ? [layer.source.path] : []));

    if (paths.some(isReact)) {
        return reactExtension(paths);
    }

    if (paths.length || ! props.react) {
        return '.vue';
    }

    return reactExtension(localCatalog.value?.entries.map((entry) => entry.path) ?? []);
});
const output = computed(() => {
    if (showDraft.value) {
        return showDraft.value;
    }

    try {
        const exports = new Map<string, string>();

        for (const layer of data.value.nodes) {
            if (! layer.source || ! isReact(layer.source.path)) {
                continue;
            }

            const { entry, source } = previewFor(layer.source) ?? {};
            const { exportName } = layer.source;
            const isPart = !! entry?.components?.[exportName ?? ''];
            const name = isPart ? exportName : (source?.exportName ?? exportName);

            if (name) {
                exports.set(layer.id, name);
            }
        }

        const code =
            extension.value === '.vue'
                ? exportVue(page.value, target.value)
                : exportReact(page.value, target.value, { path: filename.value, exports });

        return { code, error: drafts.value.find((draft) => draft.error)?.error };
    } catch (currentError) {
        return { code: '', error: errorMessage(currentError) };
    }
});
const code = computed(() => output.value.code);
const images = computed(() => {
    const names = showDraft.value
        ? showDraft.value.images
        : data.value.nodes.flatMap((layer) =>
              layer.kind === 'image' && layer.image ? ['public/' + layer.image] : [],
          );

    return [...new Set(names)];
});
const warning = computed(() => output.value.error);

function choose(id: string): void {
    wrapper.value = ! id;
    selected.value = id;
    status.value = 'Copy code';
}

const filename = computed(() => {
    if (showDraft.value) {
        return showDraft.value.name;
    }

    if (exportingSelection.value) {
        return 'Selection' + extension.value;
    }

    if (! component.value) {
        return creationName(props.canvasName, '', []) + extension.value;
    }

    const base =
        props.frame?.name
            .match(/[A-Za-z0-9]+/g)
            ?.map((segment) => segment[0].toUpperCase() + segment.slice(1))
            .join('') || 'Frame';

    return (/^[A-Z]/.test(base) && base !== 'PlaceCard' ? base : 'My' + base) + extension.value;
});
const status = ref('Copy code');

async function copyCode(): Promise<void> {
    try {
        await navigator.clipboard.writeText(code.value);
        status.value = 'Copied';
    } catch {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.vue-source')!);
        const sel = getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        status.value = 'Press ⌘C or Ctrl+C';
    }
}

function download(): void {
    const url = URL.createObjectURL(new Blob([code.value], { type: 'text/plain;charset=utf-8' }));
    const element = document.createElement('a');
    element.href = url;
    element.download = filename.value;
    element.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}
</script>
<template>
  <DialogSurface
    modal
    class="review"
    :aria-label="extension === '.vue' ? $t('exportVue') : $t('exportReact')"
    @cancel.prevent="emit('close')"
  >
    <div class="row">
      <h2 class="grow">
        {{ filename }}
      </h2>
      <ToolButton
        :aria-label="$t('close')"
        @click="emit('close')"
      >
        <X />
      </ToolButton>
    </div>
    <SegmentedControl
      v-if="frame || multiple"
      class="mt-3"
    >
      <ToolButton
        :active="component"
        @click="component = true"
      >
        {{ multiple ? $t('selectedLayers', {count: props.selection.length}) : $t('selectedComponent') }}
      </ToolButton><ToolButton
        :active="!component"
        @click="component = false"
      >
        {{ $t('wholePage') }}
      </ToolButton>
    </SegmentedControl>
    <div
      v-if="drafts.length"
      class="row flex-wrap my-3"
    >
      <ToolButton
        v-for="d in drafts"
        :key="d.id"
        :class="{ chosen: showDraft && current?.id === d.id }"
        @click="choose(d.id)"
      >
        {{ d.name }}
      </ToolButton>
      <ToolButton
        :class="{ chosen: !showDraft }"
        @click="choose('')"
      >
        {{ $t('canvasWrapper') }}
      </ToolButton>
    </div>
    <p
      v-if="warning"
      class="error"
    >
      {{ warning }}
    </p>
    <template v-if="! (warning) && (showDraft)">
      <div class="row">
        <p class="muted grow break-all">
          {{ $t('downloadACopyToSaveBeside') }} {{ showDraft.original }}.
        </p>
        <ToolButton
          v-if="showDraft.preview && !showDraft.preview.patchOnly"
          variant="primary"
          @click="emit('review', showDraft.id)"
        >
          {{ $t('reviewChanges') }}
        </ToolButton>
      </div>
      <p
        v-if="showDraft.preview?.patchOnly"
        class="muted mt-2"
      >
        {{ $t('patchOnly') }}
      </p>
      <ReviewDiff :changes="showDraft.changes" />
    </template>
    <template v-if="! (warning) && ! (showDraft)">
      <p
        v-if="drafts.length"
        class="muted"
      >
        {{ $t('downloadEachDraftAboveAsWellThisWrapper') }}
      </p>
      <p
        v-if="exportingSelection"
        class="muted mt-2"
      >
        {{ $t('selectionExport') }}
      </p>
      <p
        v-if="!exportingSelection"
        class="muted mt-2"
      >
        {{
          component
            ? 'Each text layer becomes a prop with its current text as the default.'
            : 'Export canvas layers with one view per linked set. Select a frame before export to create a reusable component.'
        }}
      </p>
      <p
        v-if="data.nodes.some((n) => n.kind === 'card')"
        class="muted mt-2"
      >
        {{ $t('placeTheFileBesideExamplePlaceCardVueAnd') }}
      </p>
      <p
        v-if="data.nodes.some((n) => n.kind === 'card' || (n.kind === 'image' && !n.image))"
        class="muted"
      >
        {{ $t('imagesReferenceTheSampleSPublicPhotosDirectory') }}
      </p>
      <p
        v-if="data.nodes.some((n) => n.source)"
        class="muted mt-2"
      >
        {{ $t('importsAreRelativeToTheSelectedFolderSave') }}
      </p>
    </template>
    <div
      v-if="images.length"
      class="muted my-2"
    >
      {{ $t('saveImages') }}
      <ImageFiles
        :paths="images"
        :project="showDraft ? showDraft.project : undefined"
        :drafts="data.nodes"
      />
    </div>
    <pre
      v-if="!warning"
      class="vue-source"
    >{{ code }}</pre>
    <div class="row justify-end">
      <ToolButton
        :disabled="!!warning"
        @click="copyCode"
      >
        <Copy />{{ status }}
      </ToolButton><ToolButton
        variant="primary"
        :disabled="!!warning"
        @click="download"
      >
        <Download />{{ extension === '.vue' ? $t('downloadVue') : 'Download ' + filename.slice(-4) }}
      </ToolButton>
    </div>
  </DialogSurface>
</template>
