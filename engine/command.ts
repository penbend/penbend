import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { apply, Conflict, inspect } from './source.ts';

const dir = fileURLToPath(new URL('../example/', import.meta.url));
try {
    const request = JSON.parse(readFileSync(0, 'utf8'));
    if (request.action === 'apply') apply(dir, request.file, request.version, request.edits);
    process.stdout.write(JSON.stringify(inspect(dir)));
} catch (error) {
    const conflict = error instanceof Conflict;
    process.stdout.write(
        JSON.stringify({
            error: conflict
                ? 'Source has changed. Your draft has been kept.'
                : 'Could not process this example. Check its fields and values.',
            conflict,
        }),
    );
    process.exitCode = 1;
}
