import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

type Result = Record<string, unknown>;

interface Job {
    resolve: (result: Result) => void;
    reject: (error: Error) => void;
}

interface Engine {
    run: (input: object) => Promise<Result>;
    waiting: () => number;
    ended: () => boolean;
    stop: () => void;
}

export interface Builder {
    build: (input: object, config: string, root: string) => Promise<Result>;
    close: () => void;
}

const marker = 'CANVAS_RESULT ';
const longestRun = 60_000;
const longestIdle = 60_000;
const extraIdle = 1000;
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

function start(config: string): Engine {
    const script = './vite-command.ts';
    const entry = import.meta.url.endsWith('.js') ? script.replace(/\.ts$/, '.js') : script;
    const file = fileURLToPath(new URL(entry, import.meta.url));
    const { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot } = process.env;
    const child = spawn(process.execPath, [file, config], {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: {
            PATH,
            HOME,
            TMPDIR,
            USERPROFILE,
            SystemRoot,
            NODE_COMPILE_CACHE: join(tmpdir(), 'penbend-compile-cache'),
        },
    });
    // The process answers its commands in the order of arrival.
    const jobs: Job[] = [];

    function fail(): void {
        for (const job of jobs.splice(0)) {
            job.reject(
                new Error(
                    'Project command failed. Check the connected folder and its dependencies.',
                ),
            );
        }
    }

    createInterface({ input: child.stdout }).on('line', (line) => {
        if (! line.startsWith(marker)) {
            return; // Config files and plugins can log before the result.
        }

        try {
            const result = JSON.parse(line.slice(marker.length));
            jobs.shift()?.resolve(result);
        } catch {
            fail();
        }
    });
    child.stdin.on('error', fail);
    child.on('error', fail);
    child.on('close', fail);

    function run(input: object): Promise<Result> {
        const timer = setTimeout(() => child.kill(), longestRun);

        return new Promise<Result>((resolve, reject) => {
            jobs.push({ resolve, reject });
            child.stdin.write(JSON.stringify(input) + '\n');
        }).finally(() => clearTimeout(timer));
    }

    function ended(): boolean {
        return child.exitCode !== null || child.signalCode !== null;
    }

    // The process completes the commands that it has, and exits.
    function stop(): void {
        child.stdin.end();
    }

    return { run, waiting: () => jobs.length, ended, stop };
}

export async function command(input: object, config: string): Promise<Result> {
    const engine = start(config);

    try {
        return await engine.run(input);
    } finally {
        engine.stop();
    }
}

function packageStamp(root: string): string {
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

// A second build in the same process takes half the time, so two builds in a row are as
// fast as a new process. An idle process holds much memory. Keep only the first one.
export function createBuilder(): Builder {
    let engines: { engine: Engine; config: string; stamp: string; timer?: NodeJS.Timeout }[] = [];
    let closed = false;

    function retire(retired: (typeof engines)[number]): void {
        engines = engines.filter((item) => item !== retired);
        clearTimeout(retired.timer);
        retired.engine.stop();
    }

    async function build(input: object, config: string, root: string): Promise<Result> {
        const stamp = packageStamp(root);
        const project = engines.filter((item) => item.config === config);
        project.filter((item) => item.stamp !== stamp || item.engine.ended()).forEach(retire);
        let current = engines.find((item) => item.config === config && item.engine.waiting() < 2);

        if (! current) {
            current = { engine: start(config), config, stamp };
            engines.push(current);
        }

        clearTimeout(current.timer);
        let result: Result | undefined;

        try {
            result = await current.engine.run(input);

            return result;
        } finally {
            if (closed || ! result || result.error) {
                retire(current);
            } else if (! current.engine.waiting()) {
                const idle = engines[0] === current ? longestIdle : extraIdle;
                clearTimeout(current.timer);
                current.timer = setTimeout(retire, idle, current);
            }
        }
    }

    function close(): void {
        closed = true;
        engines.forEach(retire);
    }

    return { build, close };
}
