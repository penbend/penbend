import { basename } from 'node:path';

import { canPreview, holdsText } from '../frameworks/shared/scan.ts';
import { sourceDigest } from '../frameworks/shared/vite.ts';

import type { Project } from '../frameworks/shared/project.ts';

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
            revisions.push(await sourceDigest(project, path));
        } catch {
            revisions.push(null);
        }
    }

    return revisions;
}
