import { lstat, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import type { Plugin } from 'vite';

// The sandbox cannot request a public URL. Pass the individual image to Vite's
// library build so it is inlined just like a relative import.
export function publicImages(root: string, directory: string | false = 'public'): Plugin {
    const folder = directory && resolve(root, directory);

    return {
        name: 'penbend-public-images',
        enforce: 'pre',
        async resolveId(id, importer) {
            if (! folder || ! importer || ! /\.vue(?:\?|$)/i.test(importer)) {
                return;
            }

            if (! /^\/[^/?#\\\0][^?#\\\0]*\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(id)) {
                return;
            }

            const file = join(folder, id.slice(1));
            const path = relative(root, file);

            if (
                path.split('/').some((part) => part.startsWith('.')) ||
                id.split('/').includes('..')
            ) {
                return;
            }

            const info = await lstat(file).catch(() => undefined);

            if (info?.isFile() && (await realpath(file)) === file) {
                return file;
            }
        },
    };
}
