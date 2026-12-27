import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setFlagsFromString } from 'node:v8';

import { answerCommand } from './answerCommand.ts';
import { forgetHost } from './environment.ts';

const config = resolve(process.argv[2]);
forgetHost();

// A build makes much garbage. Collect it before the heap grows by more than half.
setFlagsFromString('--heap-growing-percent=50');

// Each line is one command. The host decides if this process gets more than one.
for await (const line of createInterface({ input: process.stdin })) {
    await answerCommand(line, config);
}

// A plugin can keep the process open after its last command.
process.stdout.write('', () => process.exit());
