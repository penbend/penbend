import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { inProject } from './projectPaths.ts';

// List the files of a project. Read all folders at the same time and leave out the folders with
// packages and build results, because a glob needs a second for a large project.
export async function projectFiles(root: string): Promise<string[]> {
    const files: string[] = [];

    async function read(folder: string): Promise<void> {
        const entries = await readdir(join(root, folder), { withFileTypes: true });
        await Promise.all(
            entries.map((entry) => {
                if (! inProject(entry.name)) {
                    return;
                }

                const path = folder ? folder + '/' + entry.name : entry.name;

                if (entry.isDirectory()) {
                    return read(path);
                }

                if (entry.isFile()) {
                    files.push(path);
                }
            }),
        );
    }

    await read('');

    return files.sort();
}
