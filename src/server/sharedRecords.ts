import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface SharedRecords<T> {
    // Without a value, this program has nothing to tell.
    write: (value?: T) => Promise<void>;
    read: () => Promise<T[]>;
}

function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);

        return true;
    } catch (error) {
        // The program of another person exists, but this one cannot reach it.
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

// The editor and each MCP server are separate programs. Each one has a small file in the private
// folder of the person, and the others read it.
export function sharedRecords<T>(kind: string, home = homedir()): SharedRecords<T> {
    const folder = join(home, '.penbend', 'agents');
    const own = join(folder, [kind, process.pid, randomUUID()].join('_') + '.json');

    return {
        async write(value) {
            if (value === undefined) {
                await unlink(own).catch(() => undefined);

                return;
            }

            const temporary = own + '.' + randomUUID();
            await mkdir(folder, { recursive: true, mode: 0o700 });
            await writeFile(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
            await rename(temporary, own);
        },
        async read() {
            const names = await readdir(folder).catch(() => []);
            const records = names.map(async (name): Promise<T[]> => {
                const [, owner, pid] = /^([a-z]+)_(\d+)_[\w-]+\.json$/.exec(name) ?? [];

                if (owner !== kind) {
                    return [];
                }

                // A program that stopped cannot remove its own file.
                if (! isRunning(Number(pid))) {
                    await unlink(join(folder, name)).catch(() => undefined);

                    return [];
                }

                const text = await readFile(join(folder, name), 'utf8').catch(() => undefined);

                return text === undefined ? [] : [JSON.parse(text)];
            });

            return (await Promise.all(records)).flat();
        },
    };
}
