import { computed, type ComputedRef, nextTick, type Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { add, type Instance, placePreview, viewports } from '../../core/model';
import { errorMessage } from '../../core/utilities';
import { refreshConsumers } from '../preview/refreshConsumers';
import { activate, keyFor, previewFor, previews } from '../preview/session';
import {
    type Catalog,
    loadCatalog,
    localCatalog,
    type planCreation,
    selectedRoot,
} from '../preview/vite';

import type { Creation } from '../../core/creation';
import type { Canvas } from '../canvas/useCanvas';
import type { useTemplateEditing } from '../useTemplateEditing';

type CreationResult = Awaited<ReturnType<typeof planCreation>>;

interface ProjectFiles {
    indexing: Ref<boolean>;
    componentFilter: Ref<string>;
    browserCatalog: ComputedRef<Catalog | undefined>;
    currentAnchor: ComputedRef<Creation['insert']>;
    insertAt: Ref<Creation['insert']>;
    newFiles(here?: boolean): Promise<void>;
    recovered(finished: boolean): Promise<void>;
    updatesRecovered(restored: boolean): Promise<void>;
    created(result: CreationResult, spec: Creation): void;
    insertVue(source: Instance, isPage: boolean, event?: DragEvent): void;
    drop(event: DragEvent): void;
}

export function useProjectFiles(
    canvas: Canvas,
    editing: ReturnType<typeof useTemplateEditing>,
    connection: string | undefined,
    openTab: (name: string) => void,
): ProjectFiles {
    const { t } = useI18n();
    const { addCentered, change, fit, h: history, layer, library, modal, pick, toast } = canvas;
    const { busy, insertion } = editing;

    const componentFilter = ref('');
    const openedCatalog = ref('');
    const indexing = ref(false);

    async function openProjectCatalog(): Promise<void> {
        if (busy.value || indexing.value) {
            return;
        }

        indexing.value = true;

        try {
            const catalog = await loadCatalog();

            if (selectedRoot.value && catalog.id !== selectedRoot.value) {
                return;
            }

            componentFilter.value = '';
            openedCatalog.value = catalog.id;
            localCatalog.value = catalog;
        } catch (error) {
            toast(errorMessage(error));
        } finally {
            indexing.value = false;
        }
    }

    const browserCatalog = computed(() => {
        const catalog = localCatalog.value;

        if (! catalog) {
            return;
        }

        const opened = catalog.id === openedCatalog.value;

        if (
            opened ||
            [...previews.values()].some((preview) => preview.source.vite === catalog.id)
        ) {
            return catalog;
        }

        return undefined;
    });

    watch(selectedRoot, async (id) => {
        if (! id) {
            return;
        }

        try {
            const catalog = await loadCatalog(id);

            if (selectedRoot.value !== id) {
                return;
            }

            localCatalog.value = catalog;
            openedCatalog.value = id;
            componentFilter.value = '';
            openTab('Components');
        } catch (error) {
            toast(errorMessage(error));
        }
    });

    if (connection === 'atlas' || connection?.startsWith('local-')) {
        if (localCatalog.value) {
            openedCatalog.value = localCatalog.value.id;
        } else {
            void nextTick(openProjectCatalog);
        }
    }

    const insertAt = ref<Creation['insert']>();

    const currentAnchor = computed(() => {
        const source = layer.value?.source;
        const location = insertion.value;

        if (
            ! source?.vite ||
            ! location ||
            source.structure ||
            Object.keys(source.nested ?? {}).length
        ) {
            return;
        }

        const preview = previewFor(source);

        if (! preview?.isPage || ! preview.version) {
            return;
        }

        return {
            path: source.path.split('/').slice(1).join('/'),
            id: location.site.id,
            version: preview.version,
            placement: location.placement,
        };
    });

    async function newFiles(here = false): Promise<void> {
        if (indexing.value || busy.value) {
            return;
        }

        const anchor = here ? currentAnchor.value : undefined;
        const projectId = layer.value?.source?.vite;

        if (here && ! anchor) {
            return;
        }

        indexing.value = true;

        try {
            const project = await loadCatalog();

            if (modal.value) {
                return;
            }

            if (anchor && projectId !== project.id) {
                throw new Error('The active project changed. Reopen Local Vite.');
            }

            insertAt.value = anchor;
            library.value = false;
            localCatalog.value = project;
            modal.value = 'create';
        } catch (error) {
            toast(errorMessage(error));
        } finally {
            indexing.value = false;
        }
    }

    async function reopenLibrary(message: string): Promise<void> {
        try {
            localCatalog.value = await loadCatalog();
            library.value = true;
            toast(message);
        } catch (error) {
            toast(errorMessage(error));
        }
    }

    function updatesRecovered(restored: boolean): Promise<void> {
        modal.value = false;
        localCatalog.value = undefined;

        return reopenLibrary(restored ? t('filesRestored') : t('recoveryReleased'));
    }

    function recovered(finished: boolean): Promise<void> {
        modal.value = false;

        return reopenLibrary(finished ? t('creationFinished') : t('stagingReleased'));
    }

    function placeFiles(files: CreationResult['files'], spec: Creation): void {
        const existing = layer.value;
        const x = existing && ! existing.parent ? existing.x + existing.w + 48 : 0;
        const y = existing && ! existing.parent ? existing.y : 0;
        let focusId = '';
        change((draft) => {
            let left = x;

            for (const file of [...files].reverse()) {
                const preview = file.preview;

                if (file.patch) {
                    const current = draft.nodes.find(
                        (candidate) =>
                            candidate.source && keyFor(candidate.source) === keyFor(preview.source),
                    );

                    if (current) {
                        focusId = current.id;
                        continue;
                    }
                }

                const item = add(draft, 'vue', left, y);
                item.source = { ...preview.source };
                item.name = file.path.split('/').at(-1)!.slice(0, -4);
                item.w = preview.isPage ? viewports[0].w : (spec.frame?.nodes[0].w ?? 380);
                item.h = preview.isPage ? viewports[0].h : (spec.frame?.nodes[0].h ?? 240);
                placePreview(draft, item);
                left = item.x + item.w + 48;

                if (! focusId) {
                    focusId = item.id;
                }
            }
        });
        pick(focusId);
        fit();
    }

    function created(result: CreationResult, spec: Creation): void {
        const project = localCatalog.value!;
        const files = result.files;
        const entries = project.entries
            .filter((entry) => ! files.some((file) => entry.path === file.entry.path))
            .concat(files.map((file) => file.entry))
            .sort((first, second) => first.path.localeCompare(second.path));
        localCatalog.value = { ...project, entries };
        modal.value = false;
        openTab('Design');

        for (const file of files) {
            activate(file.preview);
        }

        placeFiles(files, spec);

        if (spec.insert) {
            history.value = { current: history.value.current, past: [], future: [] };
            const updated = files.find((file) => file.patch);

            if (updated) {
                void refreshConsumers(updated.preview, (path) =>
                    toast(t('refreshFailed', { path })),
                );
            }

            toast(
                t('insertedComponent', {
                    component: spec.component?.split('/').at(-1),
                    page: spec.insert.path.split('/').at(-1),
                }),
            );
        } else {
            toast(
                t('createdFiles', {
                    files: files
                        .map((file) => file.path.split('/').at(-1))
                        .join(t('fileSeparator')),
                    project: project.name,
                }),
            );
        }
    }

    function insertVue(source: Instance, isPage: boolean, event?: DragEvent): void {
        library.value = false;

        if (! event) {
            openTab('Design');
        }

        const shifted = addCentered('vue', event, {
            source: { ...source, values: {} },
            name: source.path.split('/').at(-1)!.slice(0, -4),
            ...(isPage ? { w: viewports[0].w, h: viewports[0].h } : {}),
        });

        if (shifted || (isPage && ! event)) {
            fit();
        }
    }

    function drop(event: DragEvent): void {
        const linked = previews.get(
            event.dataTransfer?.getData('application/x-penbend-component') || '',
        );

        if (linked) {
            return insertVue(linked.source, linked.isPage, event);
        }
    }

    return {
        indexing,
        componentFilter,
        browserCatalog,
        currentAnchor,
        insertAt,
        newFiles,
        recovered,
        updatesRecovered,
        created,
        insertVue,
        drop,
    };
}
