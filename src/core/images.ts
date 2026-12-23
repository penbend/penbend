// An image has one name in the design folder, in the code and in the project. The name has a
// part of the hash of its contents, so the same name is always the same image.
export const imageTypes = {
    avif: 'image/avif',
    gif: 'image/gif',
    jpg: 'image/jpeg',
    png: 'image/png',
    svg: 'image/svg+xml',
    webp: 'image/webp',
};

// The files of a project that a page can use as an image. Other names need an escape in the code.
export const pictureFile = /^[^?#%\\"'<>{}`\0\r\n]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

export type ImageType = keyof typeof imageTypes;

export const imageFolder = 'penbend-images';
export const imageLimit = 10 * 1024 * 1024;

export function validImage(name: unknown): name is string {
    return (
        typeof name === 'string' &&
        /^[a-z0-9-]{1,60}-[a-f0-9]{8}\.(?:avif|gif|jpg|png|svg|webp)$/.test(name)
    );
}

// The name of an image for a person, without its folder and its hash.
export function imageTitle(path: string): string {
    const file = path.split('/').at(-1)!;

    return file.replace(validImage(file) ? /-[a-f0-9]{8}\.\w+$/ : /\.\w+$/, '');
}

export function imageName(file: string, digest: string, type: ImageType): string {
    const title = file
        .replace(/\.[^.]*$/, '')
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 60)
        .replace(/^-|-$/g, '');

    return (title || 'image') + '-' + digest.slice(0, 8) + '.' + type;
}

// The address of an image in the public folder of an application.
export function imagePath(name: string): string {
    return '/' + name;
}
