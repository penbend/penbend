import { existsSync } from 'node:fs';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    type Builder,
    type Engine,
    type Result,
    startProgram,
} from '../../src/server/projectCommand.ts';

const program = fileURLToPath(new URL('./program.ts', import.meta.url));
const running = new Set<Promise<unknown>>();
let engine: Engine | undefined;

after(() => engine?.stop());

async function build(input: object, config: string, root?: string): Promise<Result> {
    const current = engine && ! engine.ended() ? engine : startProgram([program]);
    engine = current;
    const answer = current.run({ config, input });
    running.add(answer);

    try {
        const result = await answer;

        // Like the editor, do not trust a program after a failed build. The end of a test also
        // stops a build, because its project is gone.
        if (result.error && engine === current && (! root || existsSync(root))) {
            engine = undefined;
            current.stop();
        }

        return result;
    } finally {
        running.delete(answer);
    }
}

// All tests of a file share one builder. tests/projectCommand.test.ts tests the one of the editor.
export const builder: Builder = {
    build,
    command: (input, config) => build(input, config),
    close() {},
};

// The builds that a test started can still read its project.
export async function settle(): Promise<void> {
    await Promise.allSettled(running);
}
