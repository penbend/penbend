// The program of the editor for one project, but each line names the project. A test file has many
// small projects, and a new program for each of them needs more time than their builds.
import { createInterface } from 'node:readline';

import { answerCommand } from '../../src/server/answerCommand.ts';

for await (const line of createInterface({ input: process.stdin })) {
    const { config, input } = JSON.parse(line);
    // The folder of the last test is gone.
    process.chdir('/');
    await answerCommand(JSON.stringify(input), config);
}

process.exit();
