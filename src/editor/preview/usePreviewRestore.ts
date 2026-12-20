import { computed, ref, watch } from 'vue';

import {
    activate,
    connect,
    keyFor,
    previews,
    restoreFailures,
    restorePaused,
    restoring,
} from './session';
import { loadCatalog, localCatalog, renderVite, selectedRoot } from './vite';

import type { Instance, Page } from '../../core/model';

// Linked widths and explorations share a base preview. LiveView applies each
// draft's props and template edits separately once the base becomes available.
export function usePreviewRestore(
    page: () => Page,
    repository?: string | null,
    access?: import('../catalog/github').GitHubAccess,
) {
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
            )
                entries.set(keyFor(source), source);
        }
        return entries;
    });
    const attempt = ref(0);
    watch(
        [() => JSON.stringify([...sources.value.keys()].sort()), restorePaused, attempt],
        async ([, paused, retry], previous, cleanup) => {
            if (paused) return;
            let active = true;
            cleanup(() => {
                active = false;
                restoring.clear();
                restoreFailures.clear();
            });
            const missing = [...sources.value].filter(([key]) => ! previews.has(key));
            for (const [key] of missing) restoring.add(key);
            const viteEntries = missing.filter(([, s]) => s.vite);
            async function catalog(id: string) {
                const before = localCatalog.value;
                if (before?.id === id && retry === (previous[2] ?? 0)) return before;
                const project = await loadCatalog(id);
                if (
                    active &&
                    localCatalog.value === before && (! selectedRoot.value || project.id === selectedRoot.value) &&
                    viteEntries.some(([, s]) => s.vite === project.id)
                )
                    localCatalog.value = project;
                return project;
            }
            const projects = new Map<string, Promise<Awaited<ReturnType<typeof loadCatalog>>>>();
            async function restore([key, source]: [string, Instance]) {
                const { path, vite } = source;
                const current = () => active && ! restorePaused.value && ! previews.has(key);
                try {
                    if (vite) {
                        if (! projects.has(vite)) projects.set(vite, catalog(vite));
                        const index = await projects.get(vite);
                        if (! current()) return;
                        if (index?.id !== vite)
                            throw Error('Connect the original project in Local Vite.');
                        const file = index.entries.find((e) => e.path === path && e.type !== 'css');
                        if (! file) throw Error('File missing from the project library.');
                        const base = await renderVite(
                            { path, vite, stylesheet: index.css, values: {} },
                            file.type === 'page',
                        );
                        if (current()) activate(base);
                    } else if (
                        source.github &&
                        source.github.repo === repository &&
                        source.github.repositoryId === access?.repositoryId
                    ) {
                        const { githubFile } = await import('../catalog/github');
                        const { catalogFile } = await import('../../frameworks/shared/scan');
                        const { repo, sha } = source.github;
                        const text = await githubFile(repo, sha, path, access);
                        const entry = catalogFile(path, text);
                        await connect(
                            { path, github: source.github, values: {} },
                            entry.type === 'page',
                            async (name) => (name === path ? text : githubFile(repo, sha, name, access)),
                            current,
                        );
                    } else {
                        const { weekendEntries, weekendSources } = await import('../catalog/weekend');
                        const file = weekendEntries.find((e) => e.path === path && e.type !== 'css');
                        if (! file) throw Error('Example file unavailable.');
                        await connect(
                            { path, sample: true, values: {} },
                            file.type === 'page',
                            async (name) => {
                                const text = weekendSources.get(name);
                                if (text === undefined) throw Error('Missing example file ' + name);
                                return text;
                            },
                            current,
                        );
                    }
                } catch (error) {
                    if (current()) restoreFailures.set(key, String(error).slice(0, 240));
                } finally {
                    if (active) restoring.delete(key);
                }
            }
            // Bound concurrent Vite builds even on canvases with many files.
            const queue = viteEntries.values();
            async function worker() {
                for (const job of queue) {
                    if (! active) return;
                    await restore(job);
                }
            }
            await Promise.all([
                ...Array.from({ length: Math.min(3, viteEntries.length) }, worker),
                ...missing.filter(([, s]) => ! s.vite).map(restore),
            ]);
        },
        { immediate: true },
    );
    return { retryPreviews: () => attempt.value ++, restoreFailures, restoring };
}
