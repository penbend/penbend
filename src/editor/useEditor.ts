import { computed, type ComputedRef, inject, nextTick, ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { browserKey } from '../core/browserStorage.ts';
import { canvasSnapshot } from '../core/canvasFiles';
import { node } from '../core/model';
import { errorMessage } from '../core/utilities';
import { frameDropAt, frameStep } from './canvas/frameDrop';
import { useCanvas } from './canvas/useCanvas';
import { useText } from './canvas/useText';
import { useViewportEditing } from './canvas/useViewportEditing';
import { useProjectFonts } from './fonts/project';
import { type EditorHost, fileKey } from './host';
import { useComponentPreview } from './preview/useComponentPreview';
import { localCatalog } from './preview/vite';
import { listConflicts } from './review/conflictStore';
import { useProjectReview } from './review/useProjectReview';
import { useProjectFiles } from './sidebar/useProjectFiles';
import { useCommands } from './useCommands';
import { useComponentEditing } from './useComponentEditing';
import { type Images, useImages } from './useImages';
import { type PageImport, usePageImport } from './usePageImport';
import { useTemplateEditing } from './useTemplateEditing';

import type { SelectionTarget } from '../core/layerSelection';

export interface EditorSession {
    canvas: ReturnType<typeof useCanvas>;
    templateEditing: ReturnType<typeof useTemplateEditing>;
    projectFiles: ReturnType<typeof useProjectFiles>;
    images: Images;
    viewport: ReturnType<typeof useViewportEditing>;
    projectReview: ReturnType<typeof useProjectReview>;
    componentEditing: ReturnType<typeof useComponentEditing>;
    text: ReturnType<typeof useText>;
    commands: ReturnType<typeof useCommands>;
    managedFile: EditorHost | null;
    light: Ref<boolean>;
    renderPage: ReturnType<typeof useComponentPreview>;
    treeHover: Ref<SelectionTarget | undefined>;
    tokenFilter: Ref<string>;
    placement: ComputedRef<string | undefined>;
    frameDrop: ComputedRef<ReturnType<typeof frameDropAt>>;
    openTab(name: string): void;
    toggleAppearance(): void;
    pageImport: PageImport;
}

export function useEditor(
    reopen: () => void,
    rename: () => void,
    browseProject = false,
): EditorSession {
    const { t } = useI18n();
    const managedFile = inject(fileKey, null);
    const sourceProject = managedFile?.file.project;
    const snapshot = inject(canvasSnapshot, null);

    if (! snapshot) {
        void listConflicts().catch(() => {});
    }

    const canvas = useCanvas(duplicateChild, removeChild, reopen, finishFrameDrop);
    const renderPage = useComponentPreview(canvas);
    useProjectFonts(canvas.layer, renderPage);
    const templateEditing = useTemplateEditing(canvas, (source, focusId, consumedFrame) =>
        viewport.structureChanged(source, focusId, consumedFrame),
    );
    const images = useImages(canvas, templateEditing);
    const treeHover = ref<SelectionTarget>();
    const tokenFilter = ref('');

    // The first canvas of a design that nobody used yet.
    function isUnused(): boolean {
        return canvas.canvases.value.items.length === 1 && ! canvas.page.value.nodes.length;
    }

    // Somebody just connected this project, and the design is still empty.
    function isNew(): boolean {
        return browseProject && isUnused();
    }

    const pageImport = usePageImport(isNew, () =>
        isUnused() ? 0 : canvas.canvases.value.items.length,
    );
    void nextTick(() => {
        if (isNew()) {
            openTab('Components');
        }
    });

    const projectFiles = useProjectFiles(
        canvas,
        templateEditing,
        sourceProject?.connection,
        openTab,
    );

    const viewport = useViewportEditing(canvas, templateEditing.busy);
    const projectReview = useProjectReview(canvas, managedFile, templateEditing.busy, projectFiles);
    const componentEditing = useComponentEditing(
        canvas,
        templateEditing,
        viewport.child,
        openTab,
        projectFiles.insertVue,
    );
    const text = useText(canvas, viewport.child, templateEditing.busy, componentEditing.edit);
    const { focus, h: history, layer, modal, left, right, tab, pick, toast } = canvas;
    const { site, options: destinations, drag, busy, run, insertion } = templateEditing;
    const { indexing, componentFilter, insertVue } = projectFiles;
    const { activeScope } = viewport;
    const { openReviewOrExport } = projectReview;
    const { opening } = componentEditing;
    const { activeText } = text;

    function duplicateChild(): void {
        if (! site.value || ! destinations.value?.parent) {
            toast(t('selectLayerToDuplicate'));

            return;
        }

        if (site.value.tree?.duplicateBlocked) {
            toast(t('duplicateUnsafe'));

            return;
        }

        void run({ kind: 'duplicate', id: site.value.id });
    }

    function removeChild(): void {
        if (! site.value || ! destinations.value?.parent) {
            toast(t('selectLayerToDelete'));

            return;
        }

        void run({ kind: 'remove', id: site.value.id });
    }

    const frameDrop = computed(
        () =>
            canvas.movingFrame.value &&
            frameDropAt(history.value.current, canvas.movingFrame.value),
    );

    function finishFrameDrop(): boolean {
        const hit = frameDrop.value;

        if (! hit) {
            return false;
        }

        const project = localCatalog.value;
        const target = hit.target;

        if (! target) {
            toast(t('moveOverASupportedPageLayer'));
        } else if (! project || project.id !== hit.projectId) {
            toast(t('reconnectPage'));
        } else if (busy.value) {
            toast(t('pageChangePending'));
        } else {
            const before = history.value.current;
            // Let pointer capture release its temporary canvas before selecting the destination.
            void nextTick(() => {
                if (history.value.current !== before || modal.value || busy.value) {
                    return;
                }

                try {
                    const step = frameStep(
                        before,
                        hit.frameId,
                        project,
                        target,
                        node(before, hit.layerId)?.source?.path,
                    );
                    pick(hit.layerId);
                    void run(step, hit.frameId);
                } catch (error) {
                    toast(errorMessage(error));
                }
            });
        }

        return true;
    }

    const placement = computed(() => {
        if (layer.value?.kind === 'frame' && ! focus.value) {
            return 'Add to ' + layer.value.name;
        }

        if (! insertion.value || layer.value?.source?.vite !== localCatalog.value?.id) {
            return;
        }

        return (
            (insertion.value.placement === 'inside' ? 'Add to ' : 'Add after ') +
            insertion.value.site.name
        );
    });

    function openTab(name: string): void {
        treeHover.value = undefined;
        tab.value = name;
        left.value = true;

        if (innerWidth < 900) {
            right.value = false;
        }
    }

    const light = ref(false);

    try {
        if (! snapshot) {
            light.value = localStorage.getItem(browserKey('appearance')) === 'light';
        }
    } catch {
        /* Browser storage is optional. */
    }

    function toggleAppearance(): void {
        light.value = ! light.value;

        try {
            if (! snapshot) {
                localStorage.setItem(browserKey('appearance'), light.value ? 'light' : 'dark');
            }
        } catch {
            toast(t('appearanceChanged'));
        }
    }

    const commands = useCommands(canvas, {
        blocked: () =>
            busy.value || opening.value || indexing.value || !! drag.value || !! activeText.value,
        rename: () => {
            openTab('Design');
            void nextTick(rename);
        },
        editComponent: componentEditing.edit,
        duplicateChild,
        scope: () => activeScope.value,
        adjacent: () => destinations.value,
        reorder: (kind) => {
            if (site.value) {
                void run({ kind, id: site.value.id });
            }
        },
        ...componentEditing.commands,
        canWrap: () => !! site.value && !! destinations.value?.parent,
        wrapChild: (flex) => {
            if (site.value) {
                void run({ kind: 'wrap', id: site.value.id, layout: flex ? 'flex' : undefined });
            }
        },
        tab: (name, filter = '') => {
            if (name === 'Theme') {
                tokenFilter.value = filter;
            }

            if (name === 'Components') {
                componentFilter.value = filter;
            }

            openTab(name);
        },
        vue: openReviewOrExport,
        toggleTheme: toggleAppearance,
        images,
        insert: insertVue,
    });

    return {
        canvas,
        templateEditing,
        projectFiles,
        images,
        viewport,
        projectReview,
        componentEditing,
        text,
        commands,
        managedFile,
        light,
        renderPage,
        treeHover,
        tokenFilter,
        placement,
        frameDrop,
        openTab,
        toggleAppearance,
        pageImport,
    };
}
