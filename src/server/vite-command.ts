import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setFlagsFromString } from 'node:v8';

import { openResults } from './resultCache.ts';

const path = resolve(process.argv[2]);

function respond(text: string): void {
    // Config files and plugins can log to stdout before the response.
    process.stdout.write('\nCANVAS_RESULT ' + text + '\n');
}

async function answer(line: string): Promise<void> {
    const input = JSON.parse(line);
    const results = await openResults(path, input);
    const saved = await results?.read();

    if (saved !== undefined) {
        return respond(saved);
    }

    // Vite and the compilers need a moment to load. A saved result does not need them.
    const { run } = await import('./runCommand.ts');
    let save: Promise<void> | undefined;
    await run(
        input,
        path,
        (data, used) => {
            const text = JSON.stringify(data);
            respond(text);
            save = 'error' in data ? undefined : results?.save(text, used);
        },
        results?.state,
    );
    await save;
}

// A build makes much garbage. Collect it before the heap grows by more than half.
setFlagsFromString('--heap-growing-percent=50');

// Each line is one command. The host decides if this process gets more than one.
for await (const line of createInterface({ input: process.stdin })) {
    await answer(line);
}

// A plugin can keep the process open after its last command.
process.stdout.write('', () => process.exit());
