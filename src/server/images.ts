import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

import { imageLimit, imageName, type ImageType, imageTypes, validImage } from '../core/images.ts';
import { copyFinder, projectImages } from '../frameworks/shared/projectImages.ts';
import { link, mkdir, unlink, writeFile } from '../frameworks/shared/projectWrites.ts';
import { type Project, SourceConflict } from '../frameworks/shared/vite.ts';

// The name of a file can be wrong, so only its contents decide the type.
export function typeOf(bytes: Buffer): ImageType | undefined {
    const start = bytes.toString('latin1', 0, 16);

    if (start.startsWith('\x89PNG\r\n\x1a\n')) {
        return 'png';
    }

    if (start.startsWith('\xff\xd8\xff')) {
        return 'jpg';
    }

    if (/^GIF8[79]a/.test(start)) {
        return 'gif';
    }

    if (/^RIFF[^]{4}WEBP/.test(start)) {
        return 'webp';
    }

    if (/^[^]{4}ftypavi[fs]/.test(start)) {
        return 'avif';
    }

    const text = bytes.toString('utf8', 0, 4096).replace(/^\uFEFF/, '');

    if (/^\s*(?:<\?xml[^>]*>\s*|<!--[^]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(text)) {
        return 'svg';
    }
}

// Create the complete file at once and never replace a file. Tell if this made a new file.
async function createImage(target: string, bytes: Buffer): Promise<boolean> {
    const temporary = join(dirname(target), '.' + randomUUID() + '.tmp');
    await writeFile(temporary, bytes, { flag: 'wx' });

    try {
        await link(temporary, target);

        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw error;
        }

        if (! bytes.equals(await readFile(target))) {
            throw new SourceConflict(basename(target) + ' already exists with other contents.');
        }

        return false;
    } finally {
        await unlink(temporary);
    }
}

export async function saveImage(folder: string, name: string, data: string): Promise<string> {
    const bytes = Buffer.from(data, 'base64');
    const type = typeOf(bytes);

    if (! type) {
        throw new Error('Use a PNG, JPG, WebP, AVIF, GIF or SVG image.');
    }

    if (bytes.length > imageLimit) {
        throw new Error('Use an image up to 10 MB.');
    }

    const image = imageName(name, createHash('sha256').update(bytes).digest('hex'), type);
    await mkdir(folder, { recursive: true });
    await createImage(join(folder, image), bytes);

    return image;
}

// The images to choose from: the files of a project, and the images of the designs that the
// project does not have. The newest image of a design is the first.
export async function listImages(
    folder: string,
    root?: string,
): Promise<{ designs: string[]; files: string[] }> {
    const names = (await readdir(folder).catch(() => [])).filter(validImage);
    const files = root ? await projectImages(root) : [];
    const copyOf = await copyFinder(root ?? folder, files);
    const designs = await Promise.all(
        names.map(async (name) => {
            const file = join(folder, name);

            return { name, copy: await copyOf(file), time: (await stat(file)).mtimeMs };
        }),
    );

    return {
        files,
        designs: designs
            .filter(({ copy }) => ! copy)
            .sort((first, second) => second.time - first.time)
            .map(({ name }) => name),
    };
}

// An SVG can hold a script. The policy keeps it from running when a person opens the address.
export async function readImage(
    file: string,
): Promise<{ headers: Record<string, string>; body: Buffer }> {
    const type = extname(file).slice(1).toLowerCase().replace('jpeg', 'jpg') as ImageType;

    return {
        headers: {
            'Content-Type': imageTypes[type],
            'Content-Security-Policy':
                'sandbox; default-src \'none\'; style-src \'unsafe-inline\'; img-src data:',
        },
        body: await readFile(file),
    };
}

// Save the images of a review before its code, so the code never names a missing file.
// The result removes the new files again.
export async function addImages(
    project: Project,
    previews: { images?: string[] }[],
    isConnected: () => boolean,
): Promise<() => Promise<void>> {
    const created: string[] = [];

    async function remove(): Promise<void> {
        await Promise.all(created.map((file) => unlink(file)));
    }

    try {
        for (const path of reviewedImages(previews)) {
            const target = join(project.root, path);
            const folder = dirname(target);

            if (! isConnected()) {
                throw new SourceConflict(
                    'The connection changed. Reconnect the project before you save.',
                );
            }

            await mkdir(folder, { recursive: true });

            if ((await realpath(folder)) !== folder) {
                throw new Error('Choose a folder for new images without links.');
            }

            if (await createImage(target, await readFile(join(project.images!, basename(path))))) {
                created.push(target);
            }
        }
    } catch (error) {
        await remove();
        throw error;
    }

    return remove;
}

export function reviewedImages(previews: { images?: string[] }[]): string[] {
    return [...new Set(previews.flatMap(({ images }) => images ?? []))].sort();
}
