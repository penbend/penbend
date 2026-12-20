import { shallowRef } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';

export interface ConflictCopy {
    path: string;
    loaded: string;
    disk: string;
    proposed: string;
    draft: string;
}

interface Summary {
    id: number;
    path: string;
    time: number;
}

export const savedConflicts = shallowRef<Summary[]>([]);

// Keep source bodies out of the editor's undo history and localStorage quota.
// Only load the index on startup. A source copy is read when a user opens it.
async function transaction<T>(
    mode: IDBTransactionMode,
    run: (tx: IDBTransaction, done: (value: T) => void) => void,
): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(browserKey('saved-conflicts'), 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('index', { keyPath: 'id', autoIncrement: true });
            request.result.createObjectStore('copies');
        };

        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });

    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(['index', 'copies'], mode);
            let result: T;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(tx.error ?? Error('Browser storage unavailable.'));

            try {
                run(tx, (value) => (result = value));
            } catch (currentError) {
                tx.abort();
                reject(currentError);
            }
        });
    } finally {
        db.close();
    }
}

let generation = 0;

export async function listConflicts(): Promise<void> {
    const version = ++generation;
    const list = await transaction<Summary[]>('readonly', (tx, done) => {
        const request = tx.objectStore('index').getAll();
        request.onsuccess = () => done(request.result.reverse());
    });

    if (version === generation) {
        savedConflicts.value = list;
    }
}

export async function saveConflict(copy: ConflictCopy): Promise<void> {
    await transaction<void>('readwrite', (tx, done) => {
        const entry = tx.objectStore('index').add({ path: copy.path, time: Date.now() });
        entry.onsuccess = () => {
            tx.objectStore('copies').add(copy, entry.result);
            done();
        };
    });
    await listConflicts();
}

export async function loadConflict(id: number): Promise<ConflictCopy | undefined> {
    return transaction<ConflictCopy | undefined>('readonly', (tx, done) => {
        const request = tx.objectStore('copies').get(id);
        request.onsuccess = () => done(request.result);
    });
}

export async function removeConflict(id: number): Promise<void> {
    await transaction<void>('readwrite', (tx, done) => {
        tx.objectStore('index').delete(id);
        tx.objectStore('copies').delete(id);
        done();
    });
    await listConflicts();
}
