import { lstatSync } from 'node:fs';
import { basename, join } from 'node:path';

import { type Project, sourceLocation } from '../frameworks/shared/project.ts';
import { canPreview, holdsText } from '../frameworks/shared/scan.ts';
import { sourceDigest } from '../frameworks/shared/vite.ts';
import { checkProject, failure, openProject, readLocation } from './openProject.ts';

// A page can have a thousand files, and the editor asks for them again and again. Read a file only
// if its date or size is not the same as before.
const known = new Map<string, { stamp: string; digest: string }>();

// The clock of a disk can be coarse, so a file that just changed can change again without a new
// date. Do not remember such a file yet.
const fresh = 2000;

async function revision(project: Project, path: string): Promise<string> {
    const location = sourceLocation(project, path);
    const file = join(location.root, location.path);
    const { ino, size, mtimeMs, ctimeMs } = lstatSync(file);
    const stamp = [ino, size, mtimeMs, ctimeMs].join(' ');
    const saved = known.get(file);

    if (saved?.stamp === stamp) {
        return saved.digest;
    }

    const digest = await sourceDigest(project, path);

    if (Date.now() - Math.max(mtimeMs, ctimeMs) > fresh) {
        known.set(file, { stamp, digest });
    } else {
        known.delete(file);
    }

    return digest;
}

// Only report revisions for project sources. A deleted file should invalidate its
// consumers without preventing unrelated previews from updating.
export async function sourceStatus(project: Project, paths: string[]): Promise<(string | null)[]> {
    if (! Array.isArray(paths) || paths.length > 512) {
        throw new Error('Invalid source list.');
    }

    const revisions: (string | null)[] = [];

    for (const path of paths) {
        if (
            typeof path !== 'string' ||
            path.length > 512 ||
            /[\\?#\0]/.test(path) ||
            ! (canPreview(path) || holdsText(path) || path === basename(project.config))
        ) {
            throw new Error('Invalid preview source.');
        }

        try {
            revisions.push(await revision(project, path));
        } catch {
            revisions.push(null);
        }
    }

    return revisions;
}

// Answer the editor without a build program, for a host with a file for each connection.
export async function connectionStatus(
    config: string,
    input: { id: string; paths: string[] } & Parameters<typeof openProject>[1],
): Promise<{ revisions: (string | null)[] } | ReturnType<typeof failure>> {
    try {
        const project = await openProject(readLocation(config), input);
        checkProject(project, input.id);

        return { revisions: await sourceStatus(project, input.paths) };
    } catch (error) {
        return failure(error);
    }
}
