import { browserKey } from './browserStorage.ts';
import { commit, empty, history, type History, type Page } from './model.ts';

import type { InjectionKey } from 'vue';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export interface CanvasSnapshot {
    store: Store;
    selected: string;
}

export const canvasSnapshot: InjectionKey<CanvasSnapshot> = Symbol('canvasSnapshot');

interface Canvas {
    id: string;
    name: string;
}

export interface CanvasIndex {
    active: string;
    items: Canvas[];
}

export type CanvasAction =
    | { type: 'new'; name: string }
    | { type: 'open'; id: string }
    | { type: 'rename'; id: string; name: string };

export const indexKey = browserKey('canvases.v1');
const originalKey = browserKey('playground.v1');

export function initialIndex(): CanvasIndex {
    return {
        active: 'playground',
        items: [{ id: 'playground', name: 'Canvas 1' }],
    };
}

export function historyKey(id: string): string {
    if (id === 'playground') {
        return originalKey;
    }

    if (! /^[a-f0-9]{32}$/.test(id)) {
        throw new Error('Invalid canvas ID.');
    }

    return originalKey + '.' + id;
}

export function readIndex(store: Store): CanvasIndex {
    const raw = store.getItem(indexKey);

    if (raw === null) {
        return initialIndex();
    }

    const index: CanvasIndex = JSON.parse(raw);

    if (
        ! Array.isArray(index.items) ||
        ! index.items.some((item) => item.id === index.active) ||
        ! index.items.some((item) => item.id === 'playground') ||
        new Set(index.items.map((canvas) => canvas.id)).size !== index.items.length
    ) {
        throw new Error('Cannot read canvas list.');
    }

    for (const item of index.items) {
        historyKey(item.id);

        if (typeof item.name !== 'string' || ! item.name.trim()) {
            throw new Error('Cannot read canvas name.');
        }
    }

    return index;
}

export function readCanvas(store: Store, id: string): { history: History; raw: string | null } {
    const raw = store.getItem(historyKey(id));
    const data: History = raw === null ? history() : JSON.parse(raw);

    function valid(page: Page): boolean {
        return (
            Array.isArray(page?.nodes) && Number.isSafeInteger(page.serial) && page.tokens != null
        );
    }

    if (
        ! valid(data.current) ||
        ! Array.isArray(data.past) ||
        ! Array.isArray(data.future) ||
        ! data.past.every(valid) ||
        ! data.future.every(valid)
    ) {
        throw new Error('Cannot read this canvas.');
    }

    return { history: data, raw };
}

export function saveCanvas(
    store: Store,
    id: string,
    data: History,
    previous: string | null,
): string {
    const key = historyKey(id);
    const raw = JSON.stringify(data);

    if (store.getItem(key) !== previous) {
        throw new Error('This canvas changed in another tab. Saving is paused.');
    }

    store.setItem(key, raw);

    return raw;
}

// The original canvas keeps its existing key. Opening another canvas changes
// only the small index, never the saved source canvas or its undo history.
export function changeIndex(store: Store, action: CanvasAction): CanvasIndex {
    const index = readIndex(store);

    if (action.type !== 'new' && ! index.items.some((canvas) => canvas.id === action.id)) {
        throw new Error('Canvas unavailable.');
    }

    if (action.type === 'open') {
        readCanvas(store, action.id);
        index.active = action.id;
    } else {
        const name = action.name.trim();

        if (! name || name.length > 60) {
            throw new Error('Use a name between 1 and 60 characters.');
        }

        if (
            index.items.some(
                (canvas) =>
                    (action.type === 'new' || canvas.id !== action.id) &&
                    canvas.name.toLowerCase() === name.toLowerCase(),
            )
        ) {
            throw new Error('Choose a different canvas name.');
        }

        if (action.type === 'new') {
            const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
                byte.toString(16).padStart(2, '0'),
            ).join('');

            if (
                index.items.some((canvas) => canvas.id === id) ||
                store.getItem(historyKey(id)) !== null
            ) {
                throw new Error('Could not create the canvas. Try again.');
            }

            index.items.push({ id, name });
            index.active = id;
        } else {
            index.items.find((canvas) => canvas.id === action.id)!.name = name;
            index.active = action.id;
        }
    }

    store.setItem(indexKey, JSON.stringify(index));

    return index;
}

export function clearCanvas(data: History): void {
    // Avoid reusing frame IDs which an unfinished component form may reference.
    commit(data, { ...empty(), serial: data.current.serial });
}
