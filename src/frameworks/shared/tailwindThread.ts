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

interface Thread {
    worker: Worker;
    jobs: ((sheet?: string) => void)[];
}

let thread: Thread | undefined;

function startThread(): Thread {
    const file = import.meta.url.endsWith('.js') ? './tailwindWorker.js' : './tailwindWorker.ts';
    const worker = new Worker(fileURLToPath(new URL(file, import.meta.url)), {
        stdout: true,
        stderr: true,
    });
    const started: Thread = { worker, jobs: [] };

    function fail(): void {
        thread = thread === started ? undefined : thread;
        started.jobs.splice(0).forEach((done) => done());
    }

    worker.on('message', (sheet?: string) => started.jobs.shift()?.(sheet));
    worker.once('error', fail);
    worker.once('exit', fail);

    return started;
}

// Tailwind reads all files of a project, and nothing else can run in that time. Let it work in a
// thread of its own. The thread stays, because it needs more time to load Vite than to compile.
async function compileTailwind(input: TailwindInput): Promise<string | undefined> {
    thread ??= startThread();
    const current = thread;
    current.worker.ref();

    try {
        return await new Promise<string | undefined>((done) => {
            current.jobs.push(done);
            current.worker.postMessage(input);
        });
    } finally {
        // A program without other work can end.
        if (! current.jobs.length) {
            current.worker.unref();
        }
    }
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
