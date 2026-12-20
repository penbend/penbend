import { reactive, ref, type Ref } from 'vue';

import { historyKey, indexKey, readCanvas, readIndex } from '../core/canvasFiles';
import { createDocument, type DesignDoc } from '../core/document';
import { history, type Page } from '../core/model';

export interface Info {
    root: string;
    cloud?: string;
    projects: {
        id: string;
        name: string;
        writable: boolean;
        root?: string;
        css?: string;
        stack?: string;
        example?: boolean;
        aliases?: string[];
    }[];
    missing?: { id: string; name: string; root: string }[];
}

export interface Opened {
    path: string;
    revision: string | null;
    document: DesignDoc;
}

export interface Entry {
    name: string;
    folder: boolean;
}

export interface Recent {
    path: string;
    time: number;
}

export function blank(): Opened {
    return {
        path: '',
        revision: null,
        document: createDocument(),
    };
}

export async function request<T>(action: string, data: object = {}): Promise<T> {
    const response = await fetch('/local/' + action, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN':
                document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')!.content,
        },
        body: JSON.stringify(data),
    });
    const result = await response.json();

    if (! response.ok) {
        throw new Error(result.error || 'Restart Penbend and reload this tab.');
    }

    return result;
}

export function records(root: string): {
    list: () => Recent[];
    recovery: string;
    drafts: () => string[];
    touch(path: string): void;
} {
    const prefix = 'penbend.files.' + JSON.stringify(root) + '.';
    const recent = prefix + 'recent';
    const recovery = prefix + 'recovery.';

    function list(): Recent[] {
        return JSON.parse(localStorage.getItem(recent) ?? '[]');
    }

    return {
        list,
        recovery,
        drafts: () => Object.keys(localStorage).filter((key) => key.startsWith(recovery)),
        touch(path: string): void {
            const next = [{ path, time: Date.now() }, ...list().filter((row) => row.path !== path)];
            localStorage.setItem(recent, JSON.stringify(next.slice(0, 20)));
        },
    };
}

export interface LocalFileSession {
    file: { id: string; name: string; project: { connection: string } };
    status: Ref<string>;
    error: Ref<string>;
    store: { getItem: (id: string) => string | null; setItem(id: string, value: string): void };
    revision: Ref<number>;
    save: (as?: string) => Promise<boolean>;
    saveCopy: () => void;
    retry: () => undefined;
    leave: () => Promise<void>;
    unsaved: () => boolean;
}

export function localFile(
    initial: Opened,
    root: string,
    choose: () => void,
    recovered?: string,
): LocalFileSession {
    const recent = records(root);
    const key = recovered ?? recent.recovery + crypto.randomUUID();
    const cache = new Map<string, string>();
    const { active, canvases } = initial.document;
    cache.set(
        indexKey,
        JSON.stringify({ active, items: canvases.map(({ id, name }) => ({ id, name })) }),
    );

    for (const canvas of canvases) {
        cache.set(historyKey(canvas.id), JSON.stringify({ ...history(), current: canvas.page }));
    }

    const file = reactive({
        id: key,
        name: initial.path.split('/').pop()?.slice(0, -8) || 'Untitled',
        project: { connection: 'local-folder' },
    });
    const status = ref(initial.path ? 'Saved' : 'Unsaved');
    const error = ref('');
    let path = initial.path;
    let revision = initial.revision;
    let sequence = 0;
    let saved = recovered ? -1 : 0;
    let timer: number | undefined;
    let running: Promise<void> | undefined;
    const store = {
        getItem: (id: string) => cache.get(id) ?? null,
        setItem(id: string, value: string): void {
            if (value === cache.get(id)) {
                return;
            }

            cache.set(id, value);
            sequence++;
            status.value = path ? 'Saving…' : 'Unsaved';

            try {
                localStorage.setItem(key, JSON.stringify({ path, document: snapshot() }));
            } catch {
                error.value = 'Recovery storage is full. Save this file before leaving.';
            }

            clearTimeout(timer);

            if (path) {
                timer = window.setTimeout(() => void save(), 450);
            }
        },
    };

    function snapshot(): {
        version: number;
        format: string;
        active: string;
        canvases: { page: Page; id: string; name: string }[];
    } {
        const index = readIndex(store);

        return {
            version: 1,
            format: 'penbend',
            active: index.active,
            canvases: index.items.map((item) => ({
                ...item,
                page: readCanvas(store, item.id).history.current,
            })),
        };
    }

    async function save(as?: string): Promise<boolean> {
        clearTimeout(timer);

        if (running) {
            await running;

            return save(as);
        }

        if (! as && ! path) {
            choose();

            return false;
        }

        if (! as && saved === sequence) {
            return ! error.value;
        }

        const at = sequence;
        status.value = 'Saving…';
        running = request<{ path: string; revision: string }>('save', {
            path: as || path,
            revision: as ? null : revision,
            document: snapshot(),
        })
            .then((result) => {
                path = result.path;
                revision = result.revision;
                file.name = path.split('/').pop()!.slice(0, -8);
                saved = at;
                error.value = '';
                status.value = 'Saved';
                window.history.replaceState(null, '', '#file=' + encodeURIComponent(path));

                if (sequence === saved) {
                    localStorage.removeItem(key);
                }

                recent.touch(path);
            })
            .catch((currentError) => {
                error.value = currentError.message;
                status.value = 'Unsaved';
            })
            .finally(() => {
                running = undefined;
            });
        await running;

        if (saved !== at || error.value) {
            return false;
        }

        return saved === sequence || save();
    }

    return {
        file,
        status,
        error,
        store,
        revision: ref(0),
        save,
        saveCopy: choose,
        retry: () => void save(),
        leave: async () => {
            if (path && ! (await save())) {
                return;
            }

            if (! path && error.value) {
                return choose();
            }

            location.assign(location.pathname);
        },
        unsaved: () => sequence !== saved && Boolean(path || error.value),
    };
}
