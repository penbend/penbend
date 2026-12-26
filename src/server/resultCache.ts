import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import {
    lstat,
    mkdir,
    readdir,
    readFile,
    rename,
    rm,
    stat,
    utimes,
    writeFile,
} from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { constants, zstdCompress, zstdDecompress } from 'node:zlib';

import { projectFiles } from '../frameworks/shared/files.ts';
import { languageFolders } from '../frameworks/shared/projectPaths.ts';
import { packageStamp } from './packages.ts';

// The time and the size of each file, by its path.
export type State = Record<string, string>;

interface Saved {
    state: State;
    // The files in this result, and the names that they import. Without them, each file counts.
    used?: string[];
    names?: string[];
}

export interface Results {
    // The files of the project at this moment.
    state: State;
    read: () => Promise<string | undefined>;
    save: (text: string, used?: Set<string>) => Promise<void>;
}

const compress = promisify(zstdCompress);
const decompress = promisify(zstdDecompress);
const actions = new Set(['preview', 'outlines', 'parts', 'index']);
const largest = 60;
// The code of a server does not change a build. Its translations can.
const server = /\.(php|py|rb|erb|go|java|kt|rs|cs|ex|exs|sql|log)$/i;
const component = /\.(vue|jsx|tsx)$/i;

export function hash(text: string): string {
    return createHash('sha256').update(text).digest('hex').slice(0, 32);
}

function counts(path: string): boolean {
    return ! server.test(path) || path.split('/').some((folder) => languageFolders.has(folder));
}

async function stamp(file: string): Promise<string> {
    const info = await lstat(file).catch(() => undefined);

    return info ? info.mtimeMs + ':' + info.size : '';
}

export async function projectState(root: string): Promise<State> {
    const [files, top] = await Promise.all([projectFiles(root), readdir(root)]);
    // Settings such as .env start with a dot.
    const paths = files.filter(counts).concat(top.filter((name) => name.startsWith('.')));
    const stamps = await Promise.all(paths.map((path) => stamp(join(root, path))));

    return Object.fromEntries(paths.map((path, index) => [path, stamps[index]]));
}

// A new version of Penbend can give another result for the same files.
export async function engineStamp(): Promise<string> {
    const stamps = await Promise.all(
        ['core', 'frameworks', 'server'].map(async (name) => {
            const folder = fileURLToPath(new URL('../' + name, import.meta.url));
            const files = await readdir(folder, { recursive: true });

            return Promise.all(files.map((file) => stamp(join(folder, file))));
        }),
    );

    return hash(process.version + stamps.join());
}

// Another process can have a page or an unfinished change in the same folder.
async function storageStamp(storage: string): Promise<string> {
    const names = (await readdir(storage)).filter((name) => ! /^(vite-local|results)-/.test(name));
    const stamps = await Promise.all(names.map((name) => stamp(join(storage, name))));

    return names.map((name, index) => name + stamps[index]).join();
}

function same({ state, used, names }: Saved, current: State): boolean {
    const paths = Object.keys(current);

    if (paths.length !== Object.keys(state).length) {
        return false;
    }

    const own = new Set(used);
    const imported = new Set(names);

    return paths.every((path) => {
        if (state[path] === current[path]) {
            return true;
        }

        // Only a component that this result does not have can change without a new build.
        return (
            path in state &&
            !! used &&
            component.test(path) &&
            ! own.has(path) &&
            ! imported.has(basename(path, extname(path)))
        );
    });
}

// The results are next to the connection, unless the host has a private folder for them. A connection
// file can be part of a repository.
export function resultFolder(storage: string, root: string): string {
    return join(process.env.PENBEND_RESULTS || storage, 'results-' + hash(root).slice(0, 24));
}

// A type can come from a component that is not in the bundle.
async function importedNames(root: string, used: string[]): Promise<string[]> {
    const names = new Set<string>();
    await Promise.all(
        used.map(async (path) => {
            const text = await readFile(join(root, path), 'utf8').catch(() => '');

            for (const [, specifier] of text.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) {
                names.add(basename(specifier, extname(specifier)));
            }
        }),
    );

    return [...names];
}

export async function readResult(file: string): Promise<string> {
    return (await decompress(await readFile(file))).toString('utf8');
}

// Write a file for this person only, and never leave a half file.
export async function writeResult(file: string, text: string): Promise<void> {
    const staging = file + '.' + randomUUID();

    try {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        const data = await compress(text, {
            params: { [constants.ZSTD_c_compressionLevel]: 1 },
        });
        await writeFile(staging, data, { flag: 'wx', mode: 0o600 });
        await rename(staging, file);
    } catch {
        // The next question needs a build again.
        await rm(staging, { force: true });
    }
}

// Remove the results that nobody used for the longest time.
async function tidy(folder: string): Promise<void> {
    const names = await readdir(folder);

    if (names.length <= largest) {
        return;
    }

    const files = await Promise.all(
        names.map(async (name) => ({
            name,
            time: (await stat(join(folder, name)).catch(() => undefined))?.mtimeMs ?? 0,
        })),
    );
    const old = files.sort((first, second) => second.time - first.time).slice(largest);
    await Promise.all(old.map(({ name }) => rm(join(folder, name), { force: true })));
}

// Keep the results of builds. The same question gets the same answer while no file changed that
// can change the answer. The check reads the time of each file, because it must never be wrong.
export async function openResults(
    config: string,
    input: { action?: string; id?: string },
): Promise<Results | undefined> {
    if (! actions.has(input.action ?? '') || ! existsSync(config)) {
        return;
    }

    const connection = readFileSync(config, 'utf8');
    const { root: folder, links } = JSON.parse(connection);

    // A linked package has its files in another folder.
    if (! folder || links?.length || ! statSync(folder, { throwIfNoEntry: false })) {
        return;
    }

    const root = realpathSync(folder);
    const storage = dirname(config);
    const [state, engine, others] = await Promise.all([
        projectState(root),
        engineStamp(),
        storageStamp(storage),
    ]);
    const key = JSON.stringify([input, connection, root, packageStamp(root), engine, others]);
    const results = resultFolder(storage, root);
    const file = join(results, hash(key) + '.zst');

    async function read(): Promise<string | undefined> {
        try {
            const text = await readResult(file);
            const end = text.indexOf('\n');

            if (! same(JSON.parse(text.slice(0, end)), state)) {
                return;
            }

            const now = new Date();
            await utimes(file, now, now);

            return text.slice(end + 1);
        } catch {
            // There is no result yet, or another process removes it.
        }
    }

    async function save(text: string, used?: Set<string>): Promise<void> {
        const files = used?.size ? [...used] : undefined;
        const saved: Saved = {
            state,
            used: files,
            names: files && (await importedNames(root, files)),
        };
        await writeResult(file, JSON.stringify(saved) + '\n' + text);
        await tidy(results).catch(() => {});
    }

    return { state, read, save };
}
