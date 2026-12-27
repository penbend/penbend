import { computed, type ComputedRef, nextTick, type Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { componentName, startSource } from '../../core/instanceChanges';
import { add, type Instance, placePreview } from '../../core/model';
import { errorMessage } from '../../core/utilities';
import { activate, previewFor, previews } from '../preview/session';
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
    newFiles(): Promise<void>;
    recovered(finished: boolean): Promise<void>;
    updatesRecovered(restored: boolean): Promise<void>;
    created(result: CreationResult, spec: Creation): void;
    insertVue(source: Instance, event?: DragEvent): void;
    drop(event: DragEvent): void;
}

export function useProjectFiles(
    canvas: Canvas,
    editing: ReturnType<typeof useTemplateEditing>,
    connection: string | undefined,
    openTab: (name: string) => void,
): ProjectFiles {
    const { t } = useI18n();
    const { addCentered, change, fit, layer, library, modal, pick, toast } = canvas;
    const { busy } = editing;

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

    async function newFiles(): Promise<void> {
        if (indexing.value || busy.value) {
            return;
        }

        indexing.value = true;

        try {
            const project = await loadCatalog();

            if (modal.value) {
                return;
            }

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

    function created({ entry, path, preview }: CreationResult, { frame }: Creation): void {
        const project = localCatalog.value!;
        const entries = project.entries
            .filter((other) => other.path !== entry.path)
            .concat(entry)
            .sort((first, second) => first.path.localeCompare(second.path));
        localCatalog.value = { ...project, entries };
        modal.value = false;
        openTab('Design');
        activate(preview);

        const beside = layer.value?.parent ? undefined : layer.value;
        const file = path.split('/').at(-1)!;
        let id = '';
        change((draft) => {
            const x = beside ? beside.x + beside.w + 48 : 0;
            const item = add(draft, 'vue', x, beside?.y ?? 0);
            item.source = { ...preview.source };
            item.name = file.slice(0, -4);
            item.w = frame?.nodes[0].w ?? 380;
            item.h = frame?.nodes[0].h ?? 240;
            placePreview(draft, item);
            id = item.id;
        });
        pick(id);
        fit();
        toast(t('createdFile', { file, project: project.name }));
    }

    function insertVue(source: Instance, event?: DragEvent): void {
        library.value = false;

        if (! event) {
            openTab('Design');
        }

        const shifted = addCentered('vue', event, {
            source: startSource(source, previewFor(source)?.entry),
            name: componentName(source),
        });

        if (shifted) {
            fit();
        }
    }

    function drop(event: DragEvent): void {
        const linked = previews.get(
            event.dataTransfer?.getData('application/x-penbend-component') || '',
        );

        if (linked) {
            return insertVue(linked.source, event);
        }
    }

    return {
        indexing,
        componentFilter,
        browserCatalog,
        newFiles,
        recovered,
        updatesRecovered,
        created,
        insertVue,
        drop,
    };
}
