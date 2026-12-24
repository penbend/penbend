<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';

import { editInstance } from '../../core/instanceChanges';
import { forExport, node } from '../../core/model';
import { localCatalog } from '../preview/vite';
import CompareDrafts from './CompareDrafts.vue';
import ComponentLab from './ComponentLab.vue';
import { createExploration } from './explore';
import ExportDialog from './ExportDialog.vue';
import ImpactDialog from './ImpactDialog.vue';
import ReviewChanges from './ReviewChanges.vue';
import ReviewColors from './ReviewColors.vue';

import type { Variant } from '../../core/model';
import type { EditorSession } from '../useEditor';

const { t } = useI18n();
const { editor } = defineProps<{ editor: EditorSession }>();
const {
    canvas,
    templateEditing,
    projectFiles,
    viewport,
    projectReview,
    componentEditing,
    managedFile,
    tokenFilter,
    placement,
    openTab,
} = editor;
const {
    activeCanvas,
    h: history,
    page,
    basePage,
    selected,
    selection,
    layer,
    layers,
    modal,
    library,
    change,
    pick,
    patch,
    fit,
    toast,
} = canvas;
const { drag, busy, insertComponent } = templateEditing;
const { insertAt, newFiles, recovered, updatesRecovered, created, insertVue } = projectFiles;
const { child } = viewport;
const {
    completePage,
    changeDrafts,
    githubAccess,
    githubDrafts,
    themeId,
    initialReview,
    reviewing,
    recoveryEdits,
    reactActive,
    synced,
    colorsApplied,
    changesApplied,
    review,
    applied,
} = projectReview;
const {
    extracted,
    draftComponent,
    variantFields,
    availablePresets,
    extractInfo,
    extract,
    saveVariants,
    promote,
} = componentEditing;

const sourceProject = managedFile?.file.project;
const SavedConflicts = defineAsyncComponent(() => import('./SavedConflicts.vue'));
const RecoverUpdates = defineAsyncComponent(() => import('./RecoverUpdates.vue'));
const ProjectChanges = defineAsyncComponent(() => import('./ProjectChanges.vue'));
const NewFiles = defineAsyncComponent(() => import('./NewFiles.vue'));
const Library = defineAsyncComponent(() => import('../sidebar/Library.vue'));

const baseLayer = computed(() => node(basePage.value, selected.value));

function importColor(name: string, value: string): void {
    let key = name;
    let suffix = 2;

    while (key in page.value.tokens) {
        key = name + '-' + suffix++;
    }

    change((draft) => {
        draft.tokens[key] = value;
    });
    library.value = false;
    tokenFilter.value = '';
    openTab('Theme');
    toast(t('copiedToken', { key, name: activeCanvas.value.name }));
}

function goToDraft(id: string): void {
    modal.value = false;
    pick(id);
    fit();
}

function startExploration(name: string): void {
    let id = '';
    change((draft) => {
        id = createExploration(draft, selected.value, name).id;
    });
    goToDraft(id);
    toast(t('createdDraft', { name }));
}

function useVariant(variant: Variant): void {
    modal.value = false;
    patch({ source: editInstance(layer.value!.source!, child.value?.id, variant.values) });
}
</script>
<template>
  <ComponentLab
    v-if="(modal === 'variants' || modal === 'extract') && layer?.source"
    :mode="modal"
    :layer="layer"
    :source="layer.source"
    :child="child"
    :fields="variantFields"
    :colors="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
    :definitions="history.current.definitions"
    :folder="extractInfo?.folder ?? ''"
    :suggestion="extractInfo?.name ?? ''"
    :details="extractInfo?.details ?? []"
    :presets="availablePresets"
    :can-promote="!draftComponent && !extracted"
    @close="modal = false"
    @extract="extract"
    @promote="promote"
    @save="saveVariants"
    @use="useVariant"
  />
  <CompareDrafts
    v-if="modal === 'compare' && layer?.source"
    :page="page"
    :layer="layer"
    @select="goToDraft"
    @create="startExploration"
    @close="modal = false"
  />
  <ImpactDialog
    v-if="modal === 'impact' && layer?.source?.vite"
    :contexts="forExport(page).nodes"
    :source="layer.source"
    :colors="page.viteTokens?.[layer.source.vite]"
    @close="modal = false"
  />
  <SavedConflicts
    v-if="modal === 'archive'"
    @close="modal = false"
  />
  <component
    :is="managedFile.review"
    v-if="managedFile?.review && modal === 'github' && githubAccess && githubDrafts.length"
    :access="githubAccess"
    :drafts="githubDrafts"
    :canvas="activeCanvas.id"
    :initial="selected"
    @sync="synced"
    @export="modal = 'export'"
    @close="modal = false"
  />
  <ProjectChanges
    v-if="modal === 'changes'"
    :drafts="changeDrafts"
    :initial="initialReview"
    :preferred="selected"
    :review-instance="canvas.reviewInstance"
    :page="completePage"
    @export="modal = 'export'"
    @applied="changesApplied"
    @close="modal = false"
    @review="review"
  />
  <RecoverUpdates
    v-if="modal === 'create' && localCatalog?.interrupted"
    :catalog="localCatalog"
    @close="modal = false"
    @done="updatesRecovered"
  />
  <NewFiles
    v-if="modal === 'create' && localCatalog && !localCatalog.interrupted"
    :react="reactActive"
    :catalog="localCatalog"
    :page="basePage"
    :selected="baseLayer"
    :anchor="insertAt"
    :canvas-id="activeCanvas.id"
    @created="created"
    @recovered="recovered"
    @close="modal = false"
  />
  <Library
    v-if="library"
    :repository="sourceProject?.repository"
    :github-access="githubAccess"
    :branch="sourceProject?.branch"
    :layers="layers"
    :placement="placement"
    :busy="busy"
    :placing="!!drag?.component"
    @create="newFiles()"
    @place="insertComponent"
    @insert="insertVue"
    @use-color="importColor"
    @close="library = false"
  />
  <ReviewColors
    v-if="modal === 'colors'"
    :project="themeId"
    :overrides="page.viteTokens![themeId]"
    @applied="colorsApplied"
    @export="modal = 'export'"
    @close="modal = false"
  />
  <ReviewChanges
    v-if="modal === 'review' && reviewing"
    :layer="reviewing"
    :edits="recoveryEdits"
    :instance="canvas.reviewInstance(reviewing, completePage)"
    :page="completePage"
    @applied="applied"
    @close="modal = false"
  />
  <ExportDialog
    v-if="modal === 'export'"
    :react="reactActive"
    :canvas-name="activeCanvas.name"
    :active="selected"
    :selection="selection"
    :page="basePage"
    :frame="baseLayer?.kind === 'frame' ? baseLayer : undefined"
    @review="review"
    @close="modal = false"
  />
</template>
