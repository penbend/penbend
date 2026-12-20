import { activate, type Preview, previews } from './session';
import { renderVite } from './vite';

export async function refreshConsumers(
    updated: Preview,
    toast: (message: string) => void,
    all = false,
): Promise<void> {
    const path = updated.source.path.split('/').slice(1).join('/');

    for (const [key, item] of [...previews]) {
        if (item === updated || item.source.vite !== updated.source.vite) {
            continue;
        }

        if (
            ! all &&
            ! item.dependencies?.includes(path) &&
            ! item.entry?.sites.some((site) => site.componentPath === path)
        ) {
            continue;
        }

        try {
            const next = await renderVite(item.source, item.isPage);

            if (previews.get(key) !== item) {
                continue;
            }

            if (next.version !== item.version) {
                throw new Error();
            }

            activate(next);
        } catch {
            toast('Saved. Check ' + item.source.path + ' and refresh previews.');
        }
    }
}
