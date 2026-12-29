import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { devNull } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Method = (this: unknown, ...input: unknown[]) => unknown;

type Methods = Record<string, Method>;

// The place of the file that each function changes.
const targets: Record<string, number[]> = {
    appendFile: [0],
    chmod: [0],
    copyFile: [1],
    cp: [1],
    link: [1],
    mkdir: [0],
    rename: [0, 1],
    rm: [0],
    rmdir: [0],
    symlink: [1],
    truncate: [0],
    unlink: [0],
    utimes: [0],
    writeFile: [0],
};

// Vite loads a config from a file for a moment, and puts its cache in the packages.
const allowed = /(^|[\\/])node_modules[\\/]|\.timestamp-[^\\/]+\.mjs$/;

let root: string | undefined;

function isKept(target: unknown): boolean {
    if (! root || (typeof target !== 'string' && ! (target instanceof URL))) {
        return false;
    }

    const path = resolve(target instanceof URL ? fileURLToPath(target) : target);
    const inside = relative(root, path);

    return ! inside.startsWith('..') && ! isAbsolute(inside) && ! allowed.test(path);
}

// Penbend saves what a person applies with these functions. They keep working.
export const { chmod, link, mkdir, open, rename, rm, unlink, writeFile } = fs.promises;

// Plugins often write types, a report or a list of icons in the project. A person who looks at a
// component or saves one change does not expect that, so their writes in this folder do nothing.
export function keepProject(folder: string): void {
    if (! root) {
        guardFiles();
    }

    root = folder;
}

type Answer = (input: unknown[]) => unknown;

// Give the answer of a write that succeeded, without the write.
function skip(method: Method, places: number[], answer: Answer): Method {
    return function (...input) {
        return places.some((place) => isKept(input[place]))
            ? answer(input)
            : method.apply(this, input);
    };
}

// A plugin can also open a file and write to it later. It then writes to nothing.
function openNothing(method: Method, isWriting: (flags: unknown) => boolean): Method {
    return function (path, flags, ...input) {
        return method.call(
            this,
            isWriting(flags) && isKept(path) ? devNull : path,
            flags,
            ...input,
        );
    };
}

function writes(flags: unknown): boolean {
    return typeof flags === 'string' && /[wa+]/.test(flags);
}

function guardFiles(): void {
    const files = fs as unknown as Methods;
    const promises = fs.promises as unknown as Methods;

    for (const [name, places] of Object.entries(targets)) {
        const sync = name + 'Sync';
        files[sync] = skip(files[sync], places, () => undefined);
        promises[name] = skip(promises[name], places, () => Promise.resolve());
        files[name] = skip(files[name], places, (input) =>
            process.nextTick(input.at(-1) as () => void, null),
        );
    }

    files.open = openNothing(files.open, writes);
    files.openSync = openNothing(files.openSync, writes);
    promises.open = openNothing(promises.open, writes);
    files.createWriteStream = openNothing(files.createWriteStream, () => true);
    // Update the functions that a module already imported by name.
    syncBuiltinESMExports();
}
