import { computed, type ComputedRef, inject, nextTick, type Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import {
    addCanvases,
    type CanvasAction,
    type CanvasIndex,
    canvasSnapshot,
    changeIndex,
    clearCanvas,
    initialIndex,
    readCanvas,
    readIndex,
    saveCanvas,
} from '../../core/canvasFiles';
import { add, empty, type History, type Instance, node } from '../../core/model';
import { fileKey } from '../host';

import type { CanvasSelection } from './session';

interface ClearCanvasAction {
    type: 'clear';
}

export interface ImportedPage {
    label: string;
    source: Instance;
    // How tall the page is on a desktop, if its picture was on the screen.
    height?: number;
}

export interface CanvasStorage {
    canvases: Ref<CanvasIndex>;
    activeCanvas: ComputedRef<CanvasIndex['items'][number]>;
    saveWarning: Ref<string>;
    manageCanvas: (action: CanvasAction | ClearCanvasAction) => void;
    addPages: (pages: ImportedPage[]) => void;
}

interface StorageOptions {
    canvasHistory: Ref<History>;
    selected: CanvasSelection['selected'];
    pick: CanvasSelection['pick'];
    tool: () => void;
    fit: () => void;
    toast: (text: string) => void;
    reopen: () => void;
}

export function useStorage({
    canvasHistory,
    selected,
    pick,
    tool,
    fit,
    toast,
    reopen,
}: StorageOptions): CanvasStorage {
    const { t } = useI18n();
    const file = inject(fileKey, null);
    const snapshot = inject(canvasSnapshot, null);

    function storage(): Pick<Storage, 'getItem' | 'setItem'> {
        return snapshot?.store ?? file?.store ?? localStorage;
    }

    const canvases = ref(initialIndex());
    const activeCanvas = computed(() =>
        canvases.value.items.find((item) => item.id === canvases.value.active)!,
    );
    let lastSaved: string | null = null;
    let blocked = false;
    const saveWarning = ref('');

    try {
        canvases.value = readIndex(storage());
        const state = readCanvas(storage(), canvases.value.active);
        canvasHistory.value = state.history;

        if (snapshot) {
            pick(snapshot.selected);
        }

        lastSaved = state.raw;
    } catch {
        blocked = true;
        saveWarning.value = 'Could not read the previous canvas. Saving is paused.';
    }

    if (file) {
        watch(file.revision, () => {
            const before = canvases.value.active;
            const wasEmpty = ! canvasHistory.value.current.nodes.length;
            canvases.value = readIndex(file.store);
            const state = readCanvas(file.store, canvases.value.active);
            lastSaved = state.raw;

            if (
                before !== canvases.value.active ||
                JSON.stringify(state.history.current) !==
                    JSON.stringify(canvasHistory.value.current)
            ) {
                canvasHistory.value = state.history;

                if (! node(canvasHistory.value.current, selected.value)) {
                    pick('');
                }

                // The view of a person stays, but an empty canvas has no view to keep.
                if (wasEmpty && before === canvases.value.active) {
                    void nextTick(fit);
                }
            }
        });
    }

    function persist(data: History): void {
        try {
            lastSaved = saveCanvas(storage(), canvases.value.active, data, lastSaved);
            saveWarning.value = '';
        } catch (error) {
            saveWarning.value =
                error instanceof Error && ! (error instanceof DOMException)
                    ? error.message
                    : 'Could not save this canvas. Check browser storage before leaving.';
        }
    }

    watch(
        canvasHistory,
        () => {
            if (! blocked && (! file || JSON.stringify(canvasHistory.value) !== lastSaved)) {
                persist(canvasHistory.value);
            }
        },
        { deep: true },
    );

    function manageCanvas(action: CanvasAction | ClearCanvasAction): void {
        if (blocked || saveWarning.value) {
            throw new Error(saveWarning.value);
        }

        if (action.type === 'clear') {
            const next = { ...canvasHistory.value };
            clearCanvas(next);
            persist(next);

            if (saveWarning.value) {
                throw new Error(saveWarning.value);
            }

            canvasHistory.value = next;
            pick('');
            tool();
            fit();
            toast(t('canvasCleared'));

            return;
        }

        if (action.type === 'open' && action.id === activeCanvas.value.id) {
            fit();

            return;
        }

        const updated = changeIndex(storage(), action);

        if (action.type === 'rename') {
            canvases.value = updated;
        } else {
            reopen();
        }
    }

    function addPages(pages: ImportedPage[]): void {
        if (blocked || saveWarning.value) {
            throw new Error(saveWarning.value);
        }

        addCanvases(
            storage(),
            pages.map(({ label, source, height = 0 }) => {
                const page = empty();
                Object.assign(add(page, 'vue', 0, 0), {
                    name: label.split(' / ').at(-1),
                    w: 1440,
                    h: Math.min(9999, Math.max(960, height)),
                    source,
                });

                return { name: label, page };
            }),
        );
        reopen();
    }

    return { canvases, activeCanvas, saveWarning, manageCanvas, addPages };
}
