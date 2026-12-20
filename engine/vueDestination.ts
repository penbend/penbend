import { lstat, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { canIndex } from '../resources/ts/catalog/scan.ts';
import { type Project, SourceConflict } from './vite.ts';

export async function destination(project: Project, path: string, page: boolean, existing = false) {
    if (
        typeof path !== 'string' ||
        path.length > 400 ||
        ! canIndex(path) ||
        ! /^(?:[\w-]+\/)+[A-Z][a-zA-Z0-9]*\.vue$/.test(path)
    )
        throw Error('Use an existing project folder and a PascalCase Vue filename.');
    const parts = dirname(path).toLowerCase().split('/');
    if (
        page
            ? ! parts.some((p) => ['pages', 'views'].includes(p)) ||
              parts.some((p) => ['components', 'partials', 'stories', 'layouts'].includes(p))
            : ! parts.includes('components')
    )
        throw Error(page ? 'Select a Pages or Views folder.' : 'Select a Components folder.');
    const file = join(project.root, path);
    const folder = dirname(file);
    if ((await realpath(folder)) !== folder || ! (await lstat(folder)).isDirectory())
        throw Error('Choose a project folder without links.');
    if (
        ! existing &&
        (await readdir(folder)).some((name) => name.toLowerCase() === basename(path).toLowerCase())
    )
        throw new SourceConflict(path + ' already exists. Choose another filename.');
    return file;
}
