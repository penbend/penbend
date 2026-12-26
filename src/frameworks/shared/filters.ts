import type { Project } from './project.ts';

// The bundler checks these before it calls a plugin. A large application has thousands of files and
// imports, and each call that is not needed costs time.
export const packages = /[\\/]node_modules[\\/]/;

// The files that a person can edit. A linked package can be in a folder with packages.
export function editableFiles({ links }: Project, include?: RegExp): object {
    return { id: { include, ...(links?.length ? {} : { exclude: packages }) } };
}

export function exactly(text: string): RegExp {
    return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
}
