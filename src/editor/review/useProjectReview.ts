import { Archive, FilePlus2, Files, Redo2 } from '@lucide/vue';
import { computed, type ComputedRef, reactive, type Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { forExport, type Layer, node, type Page } from '../../core/model';
import { isReact } from '../../frameworks/adapter.ts';
import { type NestedValues, patchEntry } from '../../frameworks/shared/nested';
import { createdComponents } from '../../frameworks/shared/structure';
import { reviewPage, splitReview } from '../componentFocus';
import { newFonts } from '../fonts/project';
import { refreshConsumers } from '../preview/refreshConsumers';
import { activate, type Preview, previewFor } from '../preview/session';
import { usePreviewRestore } from '../preview/usePreviewRestore';
import { useSourceRefresh } from '../preview/useSourceRefresh';
import { loadCatalog, localCatalog } from '../preview/vite';
import { savedConflicts } from './conflictStore';
import { rebaseDrafts } from './rebase';

import type { Canvas } from '../canvas/useCanvas';
import type { DropdownItem } from '../controls';
import type { EditorHost } from '../host';
import type { GitHubAccess } from '../sidebar/github';
import type { useProjectFiles } from '../sidebar/useProjectFiles';
import type { PendingOperations } from './operations';

interface ProjectReview {
    completePage: ComputedRef<Page>;
    changeDrafts: ComputedRef<Layer[]>;
    githubAccess?: GitHubAccess;
    githubDrafts: ComputedRef<Layer[]>;
    pendingTheme: ComputedRef<string | undefined>;
    themeId: Ref<string>;
    initialReview: Ref<string | undefined>;
    reviewing: ComputedRef<Layer | undefined>;
    canReview: ComputedRef<boolean>;
    fromExport: Ref<boolean>;
    reactActive: ComputedRef<boolean>;
    projectActions: ComputedRef<DropdownItem[]>;
    synced(revision: string): void;
    reviewTheme(id: string): void;
    colorsApplied(updates: Preview[], names: string[]): void;
    changesApplied(next: Page, updates: Preview[], css?: boolean): void;
    openReviewOrExport(): void;
    review(id: string): void;
    applied(
        preview: Preview,
        edits: NestedValues,
        positions?: Map<string, number>,
        pending?: PendingOperations,
    ): void;
}

async function refreshUpdates(
    updates: Preview[],
    toast: (message: string) => void,
    css: boolean,
): Promise<void> {
    if (css) {
        await refreshConsumers(updates[0], toast, true);

        return;
    }

    for (const update of updates) {
        await refreshConsumers(update, toast);
    }
}

export function useProjectReview(
    canvas: Canvas,
    managedFile: EditorHost | null,
    busy: Ref<boolean>,
    files: ReturnType<typeof useProjectFiles>,
): ProjectReview {
    const {
        h: history,
        basePage,
        selected,
        childId,
        layer,
        layers,
        page,
        modal,
        toast,
        focus,
        exitFocus,
    } = canvas;
    const { indexing, newFiles } = files;

    const baseLayer = computed(() => node(basePage.value, selected.value));

    const completePage = computed(() => reviewPage(history.value.current));

    useSourceRefresh(
        () =>
            focus.value
                ? [...completePage.value.nodes, ...page.value.nodes]
                : completePage.value.nodes,
        toast,
    );

    const changeDrafts = computed(() =>
        forExport(completePage.value).nodes.filter(
            (draft) =>
                draft.source?.vite &&
                (draft.source.structure || Object.keys(draft.source.nested ?? {}).length),
        ),
    );
    const sourceProject = managedFile?.file.project;
    const githubAccess =
        sourceProject?.connection === 'github-app' && managedFile
            ? reactive({
                  file: managedFile.file.id,
                  repositoryId: sourceProject.repository_id!,
                  revision: sourceProject.revision!,
              })
            : undefined;

    const githubDrafts = computed(() =>
        githubAccess
            ? forExport(history.value.current).nodes.filter(
                  ({ source }) =>
                      source?.github?.repositoryId === githubAccess.repositoryId &&
                      source.github.repo === sourceProject?.repository &&
                      Object.keys(source.nested ?? {}).length,
              )
            : [],
    );

    function synced(revision: string): void {
        if (githubAccess && sourceProject) {
            githubAccess.revision = revision;
            sourceProject.revision = revision;
        }
    }

    const { retryPreviews, restoreFailures, restoring } = usePreviewRestore(
        () => history.value.current,
        sourceProject?.repository,
        githubAccess,
    );

    function changesApplied(next: Page, updates: Preview[], css = false): void {
        history.value = { current: splitReview(next), past: [], future: [] };
        childId.value = '';
        updates.forEach(activate);

        if (
            updates.some(
                (preview) =>
                    ! localCatalog.value?.entries.some(
                        (entry) => entry.path === preview.source.path,
                    ),
            )
        ) {
            const previous = localCatalog.value;
            void loadCatalog()
                .then((fresh) => {
                    if (localCatalog.value === previous && fresh.id === previous?.id) {
                        localCatalog.value = fresh;
                    }
                })
                .catch(() => toast('Refresh Local Vite to see new components.'));
        }

        modal.value = false;
        toast('Updated ' + (updates.length + Number(css)) + ' files');

        void refreshUpdates(updates, toast, css);
    }

    const pendingTheme = computed(
        () =>
            Object.entries(history.value.current.viteTokens ?? {}).find(
                ([, tokens]) => Object.keys(tokens).length,
            )?.[0],
    );
    const themeId = ref('');

    function reviewTheme(id: string): void {
        if (focus.value) {
            exitFocus();
        }

        themeId.value = id;
        modal.value = 'colors';
    }

    function colorsApplied(updates: Preview[], names: string[]): void {
        const current = history.value.current;
        const pending = current.viteTokens![themeId.value];

        for (const name of names) {
            delete pending[name];
        }

        if (! Object.keys(pending).length) {
            delete current.viteTokens![themeId.value];
        }

        history.value = { current, past: [], future: [] };
        updates.forEach(activate);
        modal.value = false;
        toast('Updated ' + updates[0].theme!.path);
    }

    const reviewId = ref('');
    const fromExport = ref(false);

    const reviewing = computed(() =>
        completePage.value.nodes.find((draft) => draft.id === reviewId.value),
    );

    const canReview = computed(() => {
        const source = baseLayer.value?.source;

        if (! source || (! source.structure && ! Object.keys(source.nested ?? {}).length)) {
            return false;
        }

        const preview = previewFor(source);

        if (! preview?.writable || ! preview.entry) {
            return false;
        }

        try {
            return (
                !! source.structure ||
                patchEntry(preview.entry, source.nested ?? {}).changes.length > 0
            );
        } catch {
            return false;
        }
    });

    const drawnDrafts = computed(() =>
        changeDrafts.value.filter((draft) => createdComponents(draft.source?.structure).length),
    );
    const initialReview = ref<string>();

    function openChanges(id?: string): void {
        initialReview.value = id;
        modal.value = 'changes';
    }

    const reactActive = computed(() => {
        const source =
            layer.value?.source ??
            changeDrafts.value[0]?.source ??
            layers.value.find((candidate) => candidate.source)?.source;

        if (source) {
            return isReact(source.path);
        }

        const entries = localCatalog.value?.entries.filter((entry) => entry.type !== 'css') ?? [];

        if (entries.length) {
            return entries.every((entry) => isReact(entry.path));
        }

        return !! localCatalog.value?.stack?.includes('React');
    });

    function openReviewOrExport(): void {
        if (focus.value) {
            exitFocus();
        }

        if (
            githubDrafts.value.length &&
            (! changeDrafts.value.length || layer.value?.source?.github)
        ) {
            modal.value = 'github';

            return;
        }

        const active = changeDrafts.value.find(
            (draftLayer) =>
                draftLayer.id === selected.value ||
                (draftLayer.linked && draftLayer.linked === layer.value?.linked),
        );
        const draft = active ?? drawnDrafts.value[0];

        if (draft || changeDrafts.value.length) {
            openChanges(draft?.id ?? changeDrafts.value[0].id);
        } else if (pendingTheme.value) {
            reviewTheme(pendingTheme.value);
        } else {
            modal.value = 'export';
        }
    }

    function review(id: string): void {
        const source = node(page.value, id)?.source;

        if (newFonts(source).length) {
            return openChanges(id);
        }

        if (createdComponents(source?.structure).length) {
            const draftLayer = node(page.value, id)!;

            return openChanges(
                drawnDrafts.value.find(
                    (item) => draftLayer.linked && item.linked === draftLayer.linked,
                )?.id ?? id,
            );
        }

        reviewId.value = id;
        fromExport.value = modal.value === 'export';
        modal.value = 'review';
    }

    function applied(
        preview: Preview,
        edits: NestedValues,
        positions?: Map<string, number>,
        pending?: PendingOperations,
    ): void {
        const previous = previewFor(reviewing.value!.source!)!;
        const current = completePage.value;
        rebaseDrafts(
            current,
            reviewId.value,
            edits,
            previous.entry!,
            preview.entry!,
            preview.version,
            previous.version,
            positions,
            pending,
        );
        history.value = { current: splitReview(current), past: [], future: [] };
        childId.value = '';
        activate(preview);
        modal.value = false;
        toast('Updated ' + preview.source.path);
        void refreshConsumers(preview, toast);
    }

    const { t } = useI18n();

    function newFilesLabel(): string {
        if (localCatalog.value?.pending) {
            return t('recoverNewFiles');
        }

        if (indexing.value) {
            return t('readingProject');
        }

        return reactActive.value ? 'New React files' : t('newVueFiles');
    }

    const projectActions = computed(() => {
        const items: DropdownItem[] = [];
        const project = localCatalog.value;

        if (project?.interrupted) {
            items.push({
                label: t('recoverFileUpdates'),
                icon: Redo2,
                action: () => {
                    modal.value = 'create';
                },
            });
        } else {
            items.push({
                label: newFilesLabel(),
                icon: project?.pending ? Redo2 : FilePlus2,
                disabled: indexing.value || busy.value,
                action: () => newFiles(),
            });
        }

        if (changeDrafts.value.length) {
            items.push({
                label: t('projectChanges'),
                icon: Files,
                count: changeDrafts.value.length,
                disabled: busy.value,
                action: () => openChanges(),
            });
        }

        if (githubDrafts.value.length) {
            items.push({
                label: t('githubReview'),
                icon: Files,
                count: githubDrafts.value.length,
                disabled: busy.value,
                action: () => {
                    modal.value = 'github';
                },
            });
        }

        if (savedConflicts.value.length) {
            items.push({
                label: t('savedConflicts'),
                icon: Archive,
                count: savedConflicts.value.length,
                disabled: busy.value,
                action: () => {
                    modal.value = 'archive';
                },
            });
        }

        if (restoreFailures.size) {
            items.push({
                label: t('retryPreviews'),
                icon: Redo2,
                disabled: !! restoring.size,
                action: retryPreviews,
            });
        }

        return items;
    });

    return {
        completePage,
        changeDrafts,
        githubAccess,
        githubDrafts,
        pendingTheme,
        themeId,
        initialReview,
        reviewing,
        canReview,
        fromExport,
        reactActive,
        projectActions,
        synced,
        reviewTheme,
        colorsApplied,
        changesApplied,
        openReviewOrExport,
        review,
        applied,
    };
}
