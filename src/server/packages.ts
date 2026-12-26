import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Node keeps loaded packages and their environment until a process ends.
const packageFiles = [
    'node_modules',
    'node_modules/.package-lock.json',
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'bun.lock',
    '.env',
    '.env.local',
    '.env.development',
    '.env.development.local',
];

export function packageStamp(root: string): string {
    const times: (number | undefined)[] = [];
    let directory = root;

    // A workspace can keep its packages in a parent directory.
    while (directory !== dirname(directory)) {
        for (const name of packageFiles) {
            times.push(statSync(join(directory, name), { throwIfNoEntry: false })?.mtimeMs);
        }

        directory = dirname(directory);
    }

    return times.join();
}
