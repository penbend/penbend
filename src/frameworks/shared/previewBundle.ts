import type { build } from 'vite';

interface PreviewBundle {
    script: string;
    sheet: string;
}

export function previewBundle(
    built: Awaited<ReturnType<typeof build>>,
    entry: string,
): PreviewBundle {
    const output = Array.isArray(built) ? built[0] : built;

    if (! output || ! ('output' in output)) {
        throw new Error('Expected one preview bundle.');
    }

    // A plugin can add a file of its own, such as a service worker. The preview does not need it.
    const names = output.output.map((file) => file.fileName);
    const chunk = output.output
        .filter((file) => file.type === 'chunk')
        .find((file) => file.facadeModuleId === entry);

    if (
        ! chunk ||
        [...chunk.imports, ...chunk.dynamicImports].some((name) => names.includes(name))
    ) {
        throw new Error('A project plugin changed the canvas entry or split its JavaScript.');
    }

    const sheet = output.output
        .filter((asset) => asset.type === 'asset')
        .filter((asset) => asset.fileName.endsWith('.css'))
        .map((asset) => String(asset.source))
        .join('\n');

    return { script: chunk.code, sheet };
}
