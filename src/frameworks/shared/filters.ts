import type { Project } from './project.ts';

function escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The files of installed packages, which nobody edits. A project can be in a folder with packages
// itself, such as the example of an installed Penbend, so its own path does not count.
// The bundler checks these before it calls a plugin. A large application has thousands of files and
// imports, and each call that is not needed costs time.
export function packagesOf(root: string): RegExp {
    const folder = /[\\/]node_modules[\\/]/;

    if (! folder.test(root)) {
        return folder;
    }

    const own = escape(root) + '[\\\\/](?!(?:.*[\\\\/])?node_modules[\\\\/])';

    return new RegExp('^(?!' + own + ').*' + folder.source);
}

// The files that a person can edit. A linked package can be in a folder with packages.
export function editableFiles({ root, links }: Project, include?: RegExp): object {
    return { id: { include, ...(links?.length ? {} : { exclude: packagesOf(root) }) } };
}

export function exactly(text: string): RegExp {
    return new RegExp('^' + escape(text) + '$');
}
