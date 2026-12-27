import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The code of a project runs in the engine, so it only gets these settings of the computer. A host
// also has a name, addresses and keys of its own, and those are not settings of the project.
const names = [
    'PATH',
    'HOME',
    'TMPDIR',
    'USERPROFILE',
    'SYSTEMROOT',
    'PENBEND_RESULTS',
    'NODE_COMPILE_CACHE',
];

// Windows writes the same name in different ways.
function isOwn(name: string): boolean {
    return names.includes(name.toUpperCase());
}

// Node starts faster with the compiled code of an earlier start. That code runs, so the folder is
// private. Other people on the computer can write in the folder for temporary files.
export function compileCache(home = homedir()): string {
    const folder = join(home, '.penbend', 'compile-cache');

    try {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
    } catch {
        // Node starts without the folder too.
    }

    return folder;
}

export function engineEnvironment(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([name]) => isOwn(name)));
}

// A host can start the engine with all of its own settings.
export function forgetHost(): void {
    for (const name of Object.keys(process.env)) {
        if (! isOwn(name)) {
            delete process.env[name];
        }
    }
}
