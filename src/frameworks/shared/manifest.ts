import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';

interface Manifest {
    pages: string[];
    excluded: string[];
    dependencies: Record<string, unknown>;
}

function paths(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((path) => typeof path === 'string') : [];
}

// The parts of package.json that Penbend uses. A project can also inherit its dependencies.
export async function readManifest(root: string): Promise<Manifest> {
    let data: {
        penbend?: { pages?: unknown; exclude?: unknown };
        dependencies?: object;
        devDependencies?: object;
    } = {};

    try {
        const file = join(root, 'package.json');
        const info = await lstat(file);

        if (info.isFile() && info.size < 500_000) {
            data = JSON.parse(await readFile(file, 'utf8')) ?? {};
        }
    } catch {
        // Continue without the file.
    }

    return {
        pages: paths(data.penbend?.pages),
        excluded: paths(data.penbend?.exclude),
        dependencies: { ...data.dependencies, ...data.devDependencies },
    };
}
