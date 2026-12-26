import { computed, ref, type ShallowReactive, watch } from 'vue';

import { errorMessage } from '../../core/utilities';
import {
    activate,
    connect,
    keyFor,
    type Preview,
    previews,
    restoreFailures,
    restorePaused,
    restoring,
} from './session';
import {
    type Catalog,
    loadCatalog,
    localCatalog,
    outlineVite,
    renderVite,
    selectedRoot,
    withStyles,
} from './vite';

import type { Instance, Page } from '../../core/model';
import type { RemoteSource } from '../host';

// Linked widths and explorations share a base preview. LiveView applies each
// draft's props and template edits separately once the base becomes available.
export interface PreviewRestore {
    retryPreviews: () => number;
    restoreFailures: ShallowReactive<Map<string, string>>;
    restoring: ShallowReactive<Set<string>>;
}

export function usePreviewRestore(
    page: () => Page,
    remote?: Pick<RemoteSource, 'owns' | 'read'>,
): PreviewRestore {
    const sources = computed(() => {
        const { definitions, nodes } = page();
        const entries = new Map<string, Instance>();

        for (const { source } of [...(definitions ?? []), ...nodes]) {
            if (source && (source.vite || source.sample || remote?.owns(source))) {
                entries.set(keyFor(source), source);
            }
        }

        return entries;
    });
    const attempt = ref(0);
    watch(
        [() => JSON.stringify([...sources.value.keys()].sort()), restorePaused, attempt],
        async ([, paused, retry], previous, cleanup) => {
            if (paused) {
                return;
            }

            let active = true;
            cleanup(() => {
                active = false;
                restoring.clear();
                restoreFailures.clear();
            });
            const missing = [...sources.value].filter(([key]) => ! previews.has(key));

            for (const [key] of missing) {
                restoring.add(key);
            }

            const viteEntries = missing.filter(([, instance]) => instance.vite);
            const shown = new Set(
                page().nodes.flatMap(({ source }) => (source ? [keyFor(source)] : [])),
            );

            async function catalog(id: string): Promise<Catalog> {
                const before = localCatalog.value;

                if (before?.id === id && retry === (previous[2] ?? 0)) {
                    return before;
                }

                const project = await loadCatalog(id);

                if (
                    active &&
                    localCatalog.value === before &&
                    (! selectedRoot.value || project.id === selectedRoot.value) &&
                    viteEntries.some(([, instance]) => instance.vite === project.id)
                ) {
                    localCatalog.value = project;
                }

                return project;
            }

            const projects = new Map<string, Promise<Awaited<ReturnType<typeof loadCatalog>>>>();

            async function restore([key, source]: [string, Instance]): Promise<void> {
                const { path, vite } = source;

                function current(): boolean {
                    return active && ! restorePaused.value && ! previews.has(key);
                }

                try {
                    if (vite) {
                        if (! projects.has(vite)) {
                            projects.set(vite, catalog(vite));
                        }

                        const index = await projects.get(vite);

                        if (! current()) {
                            return;
                        }

                        if (index?.id !== vite) {
                            throw new Error('Connect the original project in Local Vite.');
                        }

                        const file = index.entries.find(
                            (entry) => entry.path === path && entry.type !== 'css',
                        );

                        const linked = index.linkedSources?.some((prefix) =>
                            path.startsWith(index.name + '/' + prefix),
                        );

                        if (! file && ! linked) {
                            throw new Error('File missing from the project library.');
                        }

                        const saved = {
                            path,
                            vite,
                            stylesheet: source.stylesheet ?? index.css,
                            ...(source.app && { app: source.app }),
                            values: {},
                        };
                        const base = shown.has(key)
                            ? await renderVite(saved)
                            : await restoreDefinition(saved);

                        if (current()) {
                            activate(base);
                        }
                    } else if (source.github && remote?.owns(source)) {
                        const origin = source.github;
                        const text = await remote.read(origin, path);
                        await connect(
                            { path, github: origin, values: {} },
                            async (name) => (name === path ? text : remote.read(origin, name)),
                            current,
                        );
                    } else {
                        const { weekendEntries, weekendSources } =
                            await import('../sidebar/weekend');
                        const file = weekendEntries.find(
                            (entry) => entry.path === path && entry.type !== 'css',
                        );

                        if (! file) {
                            throw new Error('Example file unavailable.');
                        }

                        await connect(
                            { path, sample: true, values: {} },
                            async (name) => {
                                const text = weekendSources.get(name);

                                if (text === undefined) {
                                    throw new Error('Missing example file ' + name);
                                }

                                return text;
                            },
                            current,
                        );
                    }
                } catch (error) {
                    if (current()) {
                        restoreFailures.set(key, errorMessage(error).slice(0, 240));
                    }
                } finally {
                    if (active) {
                        restoring.delete(key);
                    }
                }
            }

            // Bound concurrent Vite builds even on canvases with many files.
            async function restoreAll(entries: [string, Instance][]): Promise<void> {
                const queue = entries.values();

                async function worker(): Promise<void> {
                    for (const job of queue) {
                        if (! active) {
                            return;
                        }

                        await restore(job);
                    }
                }

                await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker));
            }

            const views = restoreAll(viteEntries.filter(([key]) => shown.has(key)));

            // A changed component shows on its page, so its layers are enough. The page has its
            // styles. Without a page, the component needs a complete preview.
            async function restoreDefinition(source: Instance): Promise<Preview> {
                const outline = outlineVite(source, undefined);
                outline.catch(() => {});
                await views;
                const page = Array.from(previews.values()).find(
                    (preview) =>
                        ! preview.outline &&
                        preview.source.vite === source.vite &&
                        preview.source.app === source.app,
                );

                return page ? withStyles(await outline, page) : renderVite(source);
            }

            await Promise.all([
                views,
                restoreAll(viteEntries.filter(([key]) => ! shown.has(key))),
                ...missing.filter(([, instance]) => ! instance.vite).map(restore),
            ]);
        },
        { immediate: true },
    );

    return { retryPreviews: () => attempt.value++, restoreFailures, restoring };
}
