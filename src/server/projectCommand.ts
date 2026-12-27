import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { packageStamp } from './packages.ts';
import { engineStamp } from './resultCache.ts';

export type Result = Record<string, unknown>;

interface Job {
    resolve: (result: Result) => void;
    reject: (error: Error) => void;
}

export interface Engine {
    run: (input: object) => Promise<Result>;
    waiting: () => number;
    ended: () => boolean;
    stop: () => void;
}

export interface Builder {
    build: (input: object, config: string, root: string) => Promise<Result>;
    // Run a command in a program of its own.
    command: (input: object, config: string) => Promise<Result>;
    close: () => void;
}

const marker = 'CANVAS_RESULT ';
const longestRun = 60_000;
const longestIdle = 60_000;
const extraIdle = 1000;

function start(config: string): Engine {
    const script = './vite-command.ts';
    const entry = import.meta.url.endsWith('.js') ? script.replace(/\.ts$/, '.js') : script;

    return startProgram(fileURLToPath(new URL(entry, import.meta.url)), config);
}

// Start a program that answers one line for each command.
export function startProgram(...args: string[]): Engine {
    const { PATH, HOME, TMPDIR, USERPROFILE, SystemRoot, PENBEND_RESULTS } = process.env;
    const child = spawn(process.execPath, args, {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: {
            PATH,
            HOME,
            TMPDIR,
            USERPROFILE,
            SystemRoot,
            PENBEND_RESULTS,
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

// These commands only read the project, so they can share a program that stays open. A write gets a
// program of its own, so that an interrupted one never stops another command.
const readings = new Set([
    'index',
    'preview',
    'outlines',
    'parts',
    'review',
    'changes',
    'plan',
    'rule',
]);

export function isReading(action?: string): boolean {
    return readings.has(action ?? '');
}

export async function command(input: object, config: string): Promise<Result> {
    const engine = start(config);

    try {
        return await engine.run(input);
    } finally {
        engine.stop();
    }
}

// A second build in the same process takes half the time, so two builds in a row are as
// fast as a new process. An idle process holds much memory. Keep only the first one.
export function createBuilder(): Builder {
    let engines: {
        engine: Engine;
        config: string;
        stamp: string;
        early: boolean;
        timer?: NodeJS.Timeout;
    }[] = [];
    let closed = false;

    function retire(retired: (typeof engines)[number]): void {
        engines = engines.filter((item) => item !== retired);
        clearTimeout(retired.timer);
        retired.engine.stop();
    }

    async function build(input: object, config: string, root: string): Promise<Result> {
        // An engine keeps the packages and the version of Penbend that it started with.
        const stamp = packageStamp(root) + (await engineStamp());
        const project = engines.filter((item) => item.config === config);
        project.filter((item) => item.stamp !== stamp || item.engine.ended()).forEach(retire);
        // The editor asks for these before a person needs them. Nobody has to wait behind them.
        const early =
            ('action' in input && input.action === 'outlines') ||
            ('outline' in input && input.outline === 'styles');
        let current = engines.find(
            (item) => item.config === config && item.early === early && item.engine.waiting() < 2,
        );

        if (! current) {
            current = { engine: start(config), config, stamp, early };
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
                const first = engines.find((item) => ! item.early);
                const idle = first === current ? longestIdle : extraIdle;
                clearTimeout(current.timer);
                current.timer = setTimeout(retire, idle, current);
            }
        }
    }

    function close(): void {
        closed = true;
        engines.forEach(retire);
    }

    return { build, command, close };
}
