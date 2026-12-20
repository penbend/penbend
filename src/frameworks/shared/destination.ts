import { lstat, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { creationKey } from '../../core/creation.ts';
import { canPreview } from './scan.ts';
import { type Project, SourceConflict } from './vite.ts';

export async function destination(
    project: Project,
    path: string,
    page: boolean,
    existing = false,
): Promise<string> {
    if (
        typeof path !== 'string' ||
        path.length > 400 ||
        ! canPreview(path) ||
        ! /^(?:[\w-]+\/)+[A-Z][a-zA-Z0-9]*\.(vue|jsx|tsx)$/.test(path)
    ) {
        throw new Error(
            'Use an existing project folder and a PascalCase .vue, .jsx or .tsx filename.',
        );
    }

    const parts = dirname(path).toLowerCase().split('/');

    if (
        page
            ? ! parts.some((part) => ['pages', 'views'].includes(part)) ||
              parts.some((part) => ['components', 'partials', 'stories', 'layouts'].includes(part))
            : ! parts.includes('components')
    ) {
        throw new Error(page ? 'Select a Pages or Views folder.' : 'Select a Components folder.');
    }

    const file = join(project.root, path);
    const folder = dirname(file);

    if ((await realpath(folder)) !== folder || ! (await lstat(folder)).isDirectory()) {
        throw new Error('Choose a project folder without links.');
    }

    const target = creationKey(basename(path));

    if (! existing && (await readdir(folder)).some((name) => creationKey(name) === target)) {
        throw new SourceConflict(path + ' already exists. Choose another filename.');
    }

    return file;
}
