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

    const chunks = output.output.filter((currentChunk) => currentChunk.type === 'chunk');

    if (chunks.length !== 1 || chunks[0].facadeModuleId !== entry) {
        throw new Error(
            'A project plugin changed the canvas entry or created extra JavaScript chunks.',
        );
    }

    const sheet = output.output
        .filter((asset) => asset.type === 'asset')
        .filter((asset) => asset.fileName.endsWith('.css'))
        .map((asset) => String(asset.source))
        .join('\n');

    return { script: chunks[0].code, sheet };
}
