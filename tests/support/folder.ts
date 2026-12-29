import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync } from 'node:fs';
import { lstat, readdir, readFile, rm, rmdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

import { settle } from './engine.ts';

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'penbend-tests-')));
const removal = { recursive: true, force: true, maxRetries: 20, retryDelay: 50 };

after(() => rm(folder, removal));

// Remove everything except the results of builds.
async function clear(directory: string): Promise<void> {
    for (const name of await readdir(directory)) {
        const path = join(directory, name);

        if (name.startsWith('results-')) {
            continue;
        }

        // The server of an earlier test can still remove its lock.
        const info = await lstat(path).catch(() => undefined);

        if (info?.isDirectory()) {
            await clear(path);
            await rmdir(path).catch(() => undefined);
        } else {
            await rm(path, { force: true });
        }
    }
}

async function isSaving(): Promise<boolean> {
    return (await readdir(folder)).some((name) => name.endsWith('.lock'));
}

// An empty folder at the same address for each test of a file. The editor keeps a build while no
// file changes, so a test with the same project as an earlier one does not build it again.
export async function testFolder(): Promise<string> {
    // A build of the last test must not read the files of this one.
    await settle();

    // Its last save can also be busy.
    for (let tries = 0; tries < 200 && (await isSaving()); tries++) {
        await new Promise((done) => setTimeout(done, 10));
    }

    await clear(folder);

    return folder;
}

// Give each file of a project a time that follows from its contents, so that equal projects are
// equal for the editor. A change in a test gets the real time.
export async function sameTimes(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(
        entries.map(async (entry) => {
            const path = join(directory, entry.name);

            if (entry.isDirectory()) {
                return sameTimes(path);
            }

            if (entry.isFile()) {
                const digest = createHash('sha256')
                    .update(await readFile(path))
                    .digest();
                const time = 1_500_000_000 + (digest.readUInt32BE(0) % 100_000_000);
                await utimes(path, time, time);
            }
        }),
    );
}
