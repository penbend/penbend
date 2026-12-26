import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import type { Project } from './project.ts';

export interface TailwindInput {
    project: { root: string; config: string };
    style: string;
    text: string;
    // Classes that the editor offers, also if no file uses them yet.
    candidates: string[];
    mode: string;
}

// Tailwind reads all files of a project, and nothing else can run in that time. Let it work in a
// thread of its own.
function compileTailwind(input: TailwindInput): Promise<string | undefined> {
    const file = import.meta.url.endsWith('.js') ? './tailwindWorker.js' : './tailwindWorker.ts';

    return new Promise((resolve) => {
        const worker = new Worker(fileURLToPath(new URL(file, import.meta.url)), {
            workerData: input,
            stdout: true,
            stderr: true,
        });
        worker.once('message', (text) => {
            resolve(text);
            void worker.terminate();
        });
        worker.once('error', () => resolve(undefined));
        worker.once('exit', () => resolve(undefined));
    });
}

// Use the stylesheet of an earlier build if it has all classes for this component. Otherwise add
// them, so that one stylesheet soon fits each page. A class that a page does not use changes
// nothing. Without a result, the build compiles the stylesheet itself.
export async function compileSheet(
    { modules }: Project,
    input: TailwindInput,
): Promise<string | undefined> {
    const name = JSON.stringify([input.style, input.mode, input.text]);
    const saved = await modules?.sheet(name);
    const known = new Set(saved?.candidates);

    if (saved && input.candidates.every((candidate) => known.has(candidate))) {
        return saved.sheet;
    }

    const candidates = [...new Set([...known, ...input.candidates])];
    const sheet = await compileTailwind({ ...input, candidates });

    if (sheet !== undefined) {
        modules?.addSheet(name, { sheet, candidates });
    }

    return sheet;
}
