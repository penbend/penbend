import { onScopeDispose } from 'vue';
import { useI18n } from 'vue-i18n';

import { moveItemLabels } from '../../core/instanceChanges';
import { match } from './componentUsage';
import { activate, keyFor, type Preview, previews, restorePaused, sourceChanges } from './session';
import { renderVite, sourceRevisions } from './vite';

import type { Layer } from '../../core/model';

function hasDraft(layers: Layer[], key: string): boolean {
    return layers.some(
        ({ source }) =>
            source &&
            keyFor(source) === key &&
            (source.structure || Object.keys(source.nested ?? {}).length > 0),
    );
}

function visibleProjects(layers: Layer[]): Map<string, Set<Preview>> {
    const projects = new Map<string, Set<Preview>>();

    for (const { source } of layers) {
        if (! source?.vite) {
            continue;
        }

        const base = previews.get(keyFor(source));

        if (! base?.watched?.length) {
            continue;
        }

        const entries = projects.get(source.vite) ?? new Set<Preview>();
        entries.add(base);
        projects.set(source.vite, entries);
    }

    return projects;
}

export function useSourceRefresh(layers: () => Layer[], toast: (message: string) => void): void {
    const { t } = useI18n();
    const delay = Number(
        document.querySelector<HTMLMetaElement>('meta[name=penbend-source-refresh]')?.content,
    );

    if (! delay) {
        return;
    }

    const controller = new AbortController();
    const retries = new WeakMap<Preview, number>();
    let running = false;

    function current(base: Preview): boolean {
        const key = keyFor(base.source);

        return (
            ! controller.signal.aborted &&
            previews.get(key) === base &&
            layers().some(({ source }) => source && keyFor(source) === key)
        );
    }

    async function refresh(base: Preview, revisions: Map<string, string | null>): Promise<void> {
        if (! current(base)) {
            return;
        }

        const key = keyFor(base.source);
        const changed = base.watched!.filter(([path, value]) => revisions.get(path) !== value);
        const previous = sourceChanges.get(key);

        if (! changed.length) {
            sourceChanges.delete(key);

            return;
        }

        const files = changed.map(([path]) => path);
        const revision = JSON.stringify(files.map((file) => [file, revisions.get(file)]));
        const same = previous?.base === base && previous.revision === revision;

        if (hasDraft(layers(), key)) {
            if (! same || previous.failure) {
                sourceChanges.set(key, { base, files, revision });
                toast(t('reviewChangedSource', { path: base.source.path }));
            }

            return;
        }

        if (same && previous.failure && (retries.get(base) ?? 0) > Date.now()) {
            return;
        }

        try {
            const next = await renderVite(base.source, base.isPage);

            if (! current(base)) {
                return;
            }

            if (hasDraft(layers(), key)) {
                sourceChanges.set(key, { base, files, revision });

                return;
            }

            for (const { source } of layers()) {
                if (source && keyFor(source) === key) {
                    moveItemLabels(source, (id) => match(base.entry!, next.entry!, id));
                }
            }

            activate(next);
        } catch {
            if (current(base)) {
                retries.set(base, Date.now() + 15000);
                sourceChanges.set(key, { base, files, revision, failure: true });

                if (! same) {
                    toast(t('lastPreview', { path: base.source.path }));
                }
            }
        }
    }

    async function check(id: string, entries: Set<Preview>): Promise<void> {
        const paths = new Set<string>();

        for (const entry of entries) {
            for (const [path] of entry.watched!) {
                paths.add(path);
            }
        }

        const list = [...paths];
        const revisions = new Map<string, string | null>();

        for (let start = 0; start < list.length; start += 512) {
            const batch = list.slice(start, start + 512);
            const values = await sourceRevisions(id, batch, controller.signal);
            batch.forEach((path, index) => revisions.set(path, values[index]));
        }

        for (const entry of entries) {
            await refresh(entry, revisions);
        }
    }

    async function poll(): Promise<void> {
        if (running || document.hidden || restorePaused.value || controller.signal.aborted) {
            return;
        }

        running = true;

        try {
            for (const [id, entries] of visibleProjects(layers())) {
                try {
                    await check(id, entries);
                } catch {
                    // A project may be reconnecting. Retry it independently on the next tick.
                }
            }
        } finally {
            running = false;
        }
    }

    const timer = window.setInterval(poll, delay);
    document.addEventListener('visibilitychange', poll);
    onScopeDispose(() => {
        controller.abort();
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', poll);
    });
}
