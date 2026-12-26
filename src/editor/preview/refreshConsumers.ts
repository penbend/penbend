import { activate, type Preview, previews } from './session';
import { renderVite } from './vite';

export async function refreshConsumers(
    updated: Preview,
    onFailure: (path: string) => void,
    all = false,
): Promise<void> {
    const path = updated.source.path.split('/').slice(1).join('/');

    for (const [key, item] of [...previews]) {
        if (item === updated || item.source.vite !== updated.source.vite) {
            continue;
        }

        // Another application can show the same file with its own styles.
        const same = item.source.path === updated.source.path;

        if (
            ! all &&
            ! same &&
            ! item.dependencies?.includes(path) &&
            ! item.entry?.sites.some((site) => site.componentPath === path)
        ) {
            continue;
        }

        try {
            const next = await renderVite(item.source);

            if (previews.get(key) !== item) {
                continue;
            }

            if (! same && next.version !== item.version) {
                throw new Error();
            }

            activate(next);
        } catch {
            onFailure(item.source.path);
        }
    }
}
