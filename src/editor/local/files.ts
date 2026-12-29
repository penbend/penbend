import { reactive, ref, type Ref } from 'vue';

import { historyKey, indexKey, readCanvas, readIndex } from '../../core/canvasFiles';
import { createDocument, type DesignDoc, reconnectProject } from '../../core/document';
import { history, type Page } from '../../core/model';

import type { ImageStore } from '../host';

export interface Info {
    root: string;
    // The version of Penbend, and of the system that it runs on.
    version: string;
    system: string;
    cloud?: string;
    projects: {
        id: string;
        name: string;
        root?: string;
        css?: string;
        stack?: string;
        example?: boolean;
        aliases?: string[];
    }[];
    missing?: { id: string; name: string; root: string }[];
    // The reason that the folder in which Penbend started is not in the list.
    problem?: string;
}

export interface Opened {
    path: string;
    revision: string | null;
    document: DesignDoc;
}

interface FileChanges {
    stamp: string;
    opened?: Opened;
}

class RevisionConflict extends Error {}

export interface Entry {
    name: string;
    folder: boolean;
    // The time of the last change of a design.
    changed?: number;
}

export function blank(): Opened {
    return {
        path: '',
        revision: null,
        document: createDocument(),
    };
}

export async function request<T>(
    action: string,
    data: object = {},
    options: Pick<RequestInit, 'signal' | 'keepalive'> = {},
): Promise<T> {
    const response = await fetch('/local/' + action, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN':
                document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')!.content,
        },
        body: JSON.stringify(data),
        ...options,
    });
    const result = await response.json();

    if (! response.ok && result.conflict) {
        throw new RevisionConflict(result.error);
    }

    if (! response.ok) {
        throw new Error(result.error || 'Restart Penbend and reload this tab.');
    }

    return result;
}

// Open the folder window of the system. An empty answer means that the person closed it.
export async function chooseFolder(signal: AbortSignal): Promise<string> {
    return (await request<{ path: string }>('folder', {}, { signal })).path;
}

// The added project is new for this person. A replaced one keeps its place.
export async function connectFolder(
    info: Info,
    path: string,
    replace?: string,
): Promise<{ next: Info; added?: Info['projects'][number] }> {
    const known = new Set(info.projects.map((project) => project.id));
    const next = await request<Info>('connect', { path: path.trim(), replace });

    return {
        next,
        added: replace ? undefined : next.projects.find((project) => ! known.has(project.id)),
    };
}

async function base64(file: File): Promise<string> {
    const reader = new FileReader();
    await new Promise((resolve, reject) => {
        reader.addEventListener('load', resolve);
        reader.addEventListener('error', reject);
        reader.readAsDataURL(file);
    });

    return (reader.result as string).split(',')[1] ?? '';
}

// The images are in a folder next to the designs.
export const images: ImageStore = {
    async add(file) {
        const data = await base64(file);

        return (await request<{ image: string }>('image', { name: file.name, data })).image;
    },
    url: (image) => '/images/' + image,
    async list(project) {
        const { designs, files, websites, address } = await request<{
            designs: string[];
            files: string[];
            websites: { path: string; address: string; file: string }[];
            address: string;
        }>('images', { id: project });

        return [
            ...files.map((path) => ({
                path,
                project,
                url: address + path.split('/').map(encodeURIComponent).join('/'),
            })),
            ...websites.map((image) => ({
                path: image.path,
                address: image.address,
                url: address.replace(/[^/]*\/$/, 'web/') + image.file,
            })),
            ...designs.map((path) => ({ path, url: images.url(path) })),
        ];
    },
    async saveIn(project, folder) {
        await request('images', { id: project, folder });
    },
    async download(addresses) {
        const answer = await request<{ images: Record<string, string | null> }>('web-images', {
            addresses,
        });

        return answer.images;
    },
};

// The drafts in this browser that have no file yet, or that could not be saved.
export function records(root: string): { recovery: string; drafts: () => string[] } {
    const recovery = 'penbend.files.' + JSON.stringify(root) + '.recovery.';

    return {
        recovery,
        drafts: () => Object.keys(localStorage).filter((key) => key.startsWith(recovery)),
    };
}

export interface LocalFileSession {
    file: { id: string; name: string; project: { connection: string } };
    path: Ref<string>;
    status: Ref<string>;
    error: Ref<string>;
    store: { getItem: (id: string) => string | null; setItem(id: string, value: string): void };
    revision: Ref<number>;
    conflict: Ref<boolean>;
    refresh: (paused: () => boolean) => Promise<void>;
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
    projects: Info['projects'],
    recovered?: string,
): LocalFileSession {
    const key = recovered ?? records(root).recovery + crypto.randomUUID();
    let cache = new Map<string, string>();
    const refreshed = ref(0);
    const conflict = ref(false);
    let stamp: string | undefined;
    let refreshing = false;

    function load(design: DesignDoc, current?: string): void {
        for (const project of projects) {
            if (project.aliases?.length) {
                reconnectProject(design, project.aliases, project.id);
            }
        }

        const next = new Map<string, string>();
        const items = design.canvases.map(({ id, name }) => ({ id, name }));
        const active = items.some((item) => item.id === current) ? current : design.active;
        next.set(indexKey, JSON.stringify({ active, items }));

        for (const canvas of design.canvases) {
            const id = historyKey(canvas.id);
            const previous = cache.get(id);

            if (
                previous &&
                JSON.stringify(JSON.parse(previous).current) === JSON.stringify(canvas.page)
            ) {
                next.set(id, previous);
            } else {
                next.set(id, JSON.stringify({ ...history(), current: canvas.page }));
            }
        }

        cache = next;
    }

    load(initial.document);

    const file = reactive({
        id: key,
        name: initial.path.split('/').pop()?.slice(0, -8) || 'Untitled',
        project: { connection: 'local-folder' },
    });
    const status = ref(initial.path ? 'Saved' : 'Unsaved');
    const error = ref('');
    const path = ref(initial.path);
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
            status.value = path.value && ! conflict.value ? 'Saving…' : 'Unsaved';

            try {
                localStorage.setItem(
                    key,
                    JSON.stringify({ path: path.value, document: snapshot() }),
                );
            } catch {
                error.value = 'Recovery storage is full. Save this file before leaving.';
            }

            clearTimeout(timer);

            if (path.value && ! conflict.value) {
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

    function markConflict(): void {
        clearTimeout(timer);
        conflict.value = true;
        status.value = 'Unsaved';
        error.value = 'Design changed on disk. Save a copy.';
    }

    async function refresh(paused: () => boolean): Promise<void> {
        if (! path.value || refreshing || running || conflict.value || paused()) {
            return;
        }

        const target = path.value;
        const expected = revision;
        refreshing = true;

        try {
            const changes = await request<FileChanges>('changes', {
                path: target,
                revision,
                stamp,
            });

            if (running || path.value !== target || revision !== expected || paused()) {
                return;
            }

            if (changes.opened) {
                if (saved !== sequence) {
                    markConflict();

                    return;
                }

                load(changes.opened.document, readIndex(store).active);
                revision = changes.opened.revision;
                refreshed.value++;
            }

            stamp = changes.stamp;
        } catch {
            // Retry on the next poll. An incomplete external write must leave the session intact.
        } finally {
            refreshing = false;
        }
    }

    async function save(as?: string): Promise<boolean> {
        clearTimeout(timer);

        if (running) {
            await running;

            return save(as);
        }

        if (! as && (! path.value || conflict.value)) {
            choose();

            return false;
        }

        if (! as && saved === sequence) {
            return ! error.value;
        }

        const at = sequence;
        status.value = 'Saving…';
        running = request<{ path: string; revision: string }>('save', {
            path: as || path.value,
            revision: as ? null : revision,
            document: snapshot(),
        })
            .then((result) => {
                path.value = result.path;
                conflict.value = false;
                stamp = undefined;
                revision = result.revision;
                file.name = result.path.split('/').pop()!.slice(0, -8);
                saved = at;
                error.value = '';
                status.value = 'Saved';
                window.history.replaceState(null, '', '#file=' + encodeURIComponent(result.path));

                if (sequence === saved) {
                    localStorage.removeItem(key);
                }
            })
            .catch((currentError) => {
                if (currentError instanceof RevisionConflict) {
                    markConflict();

                    return;
                }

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
        path,
        status,
        error,
        store,
        revision: refreshed,
        conflict,
        refresh,
        save,
        saveCopy: choose,
        retry: () => void save(),
        leave: async () => {
            if (path.value && ! (await save())) {
                return;
            }

            if (! path.value && error.value) {
                return choose();
            }

            location.assign(location.pathname);
        },
        unsaved: () => sequence !== saved && Boolean(path.value || error.value),
    };
}
