import { computed, ref, type ShallowReactive, watch } from 'vue';

import { errorMessage } from '../../core/utilities';
import {
    activate,
    connect,
    keyFor,
    previews,
    restoreFailures,
    restorePaused,
    restoring,
} from './session';
import { type Catalog, loadCatalog, localCatalog, renderVite, selectedRoot } from './vite';

import type { Instance, Page } from '../../core/model';
import type { GitHubAccess } from '../sidebar/github';

// Linked widths and explorations share a base preview. LiveView applies each
// draft's props and template edits separately once the base becomes available.
export interface PreviewRestore {
    retryPreviews: () => number;
    restoreFailures: ShallowReactive<Map<string, string>>;
    restoring: ShallowReactive<Set<string>>;
}

export function usePreviewRestore(
    page: () => Page,
    repository?: string | null,
    access?: GitHubAccess,
): PreviewRestore {
    const sources = computed(() => {
        const { definitions, nodes } = page();
        const entries = new Map<string, Instance>();

        for (const { source } of [...(definitions ?? []), ...nodes]) {
            if (
                source?.vite ||
                source?.sample ||
                (source?.github &&
                    source.github.repo === repository &&
                    source.github.repositoryId === access?.repositoryId)
            ) {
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

                        const base = await renderVite(
                            { path, vite, stylesheet: index.css, values: {} },
                            file?.type === 'page',
                        );

                        if (current()) {
                            activate(base);
                        }
                    } else if (
                        source.github &&
                        source.github.repo === repository &&
                        source.github.repositoryId === access?.repositoryId
                    ) {
                        const { githubFile } = await import('../sidebar/github');
                        const { catalogFile } = await import('../../frameworks/shared/scan');
                        const { repo, sha } = source.github;
                        const text = await githubFile(repo, sha, path, access);
                        const entry = catalogFile(path, text);
                        await connect(
                            { path, github: source.github, values: {} },
                            entry.type === 'page',
                            async (name) =>
                                name === path ? text : githubFile(repo, sha, name, access),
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
                            file.type === 'page',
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
            const queue = viteEntries.values();

            async function worker(): Promise<void> {
                for (const job of queue) {
                    if (! active) {
                        return;
                    }

                    await restore(job);
                }
            }

            await Promise.all([
                ...Array.from({ length: Math.min(3, viteEntries.length) }, worker),
                ...missing.filter(([, instance]) => ! instance.vite).map(restore),
            ]);
        },
        { immediate: true },
    );

    return { retryPreviews: () => attempt.value++, restoreFailures, restoring };
}
