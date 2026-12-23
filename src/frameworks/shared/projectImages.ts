import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import { importPath } from '../../core/creation.ts';
import { pictureFile, validImage } from '../../core/images.ts';
import { readManifest } from './manifest.ts';
import { inProject } from './scan.ts';

import type { Project } from './project.ts';

function usable(path: string): boolean {
    return pictureFile.test(path) && inProject(path);
}

// A folder for new images can be new too.
export function usableFolder(folder: unknown): folder is string {
    return typeof folder === 'string' && usable(folder + '/image.png');
}

export async function projectImages(root: string): Promise<string[]> {
    const excluded = new Set((await readManifest(root)).excluded);
    const images: string[] = [];

    async function visit(directory: string): Promise<void> {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const file = join(directory, entry.name);
            const path = relative(root, file);

            if (excluded.has(path) || ! inProject(path)) {
                continue;
            }

            if (entry.isDirectory()) {
                await visit(file);
            } else if (entry.isFile() && usable(path)) {
                images.push(path);
            }
        }
    }

    await visit(root);

    return images.sort();
}

export async function projectImage(root: string, path: string): Promise<string | undefined> {
    if (! usable(path)) {
        return;
    }

    const file = join(root, path);
    const info = await lstat(file).catch(() => undefined);

    return info?.isFile() && (await realpath(file)) === file ? file : undefined;
}

// Find the image of a project that has the same contents as a file.
export async function copyFinder(
    root: string,
    images: string[],
): Promise<(file: string) => Promise<string | undefined>> {
    const known = await Promise.all(
        images.map(async (path) => ({ path, size: (await lstat(join(root, path))).size })),
    );

    return async (file) => {
        const { size } = await lstat(file);

        for (const image of known) {
            if (
                image.size === size &&
                (await readFile(file)).equals(await readFile(join(root, image.path)))
            ) {
                return image.path;
            }
        }
    };
}

// The folder with files that keep their address. Without this folder in the settings of Vite,
// the server of the application can still serve it.
export async function publicFolder(
    root: string,
    setting: string | false = 'public',
): Promise<string | undefined> {
    const path = relative(root, resolve(root, setting || 'public'));

    if (! inProject(path)) {
        return;
    }

    const known = setting || (await lstat(join(root, path)).catch(() => undefined))?.isDirectory();

    return known ? path : undefined;
}

// An image of a design can be in the code before it is in the project.
export async function designImage(project: Project, name: string): Promise<string | undefined> {
    if (! project.images || ! validImage(name)) {
        return;
    }

    const file = join(project.images, name);
    const info = await lstat(file).catch(() => undefined);

    return info?.isFile() ? file : undefined;
}

// Give each image its path in the project. An image of a design uses the file with the same
// contents when the project has one, and otherwise goes to the folder for new images.
async function placeImages(
    project: Project,
    names: string[],
    folder: string | undefined,
): Promise<Map<string, string>> {
    const { root } = project;
    const places = new Map<string, string>();
    let copyOf: Awaited<ReturnType<typeof copyFinder>> | undefined;

    async function place(name: string): Promise<string> {
        const missing = new Error('Cannot find the image ' + name + '. Add it again.');

        if (! validImage(name)) {
            if (typeof name !== 'string' || ! (await projectImage(root, name))) {
                throw missing;
            }

            return name;
        }

        const path = (project.imageFolder ?? folder ?? 'src/assets') + '/' + name;

        if (await projectImage(root, path)) {
            return path;
        }

        const image = await designImage(project, name);

        if (! image) {
            throw missing;
        }

        copyOf ??= await copyFinder(root, await projectImages(root));

        return (await copyOf(image)) ?? path;
    }

    for (const name of names) {
        places.set(name, await place(name));
    }

    return places;
}

// The address of each image in the code of one file: an absolute address for the public folder,
// and a relative address that needs an import for each other folder.
export async function imageAddresses(
    project: Project,
    names: string[],
    owner: string,
    folder: string | undefined,
): Promise<Map<string, string>> {
    const places = await placeImages(project, names, folder);

    return new Map(
        Array.from(places, ([name, path]) => [
            name,
            folder && path.startsWith(folder + '/')
                ? path.slice(folder.length)
                : importPath(owner, path),
        ]),
    );
}
