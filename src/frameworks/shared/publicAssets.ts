import { lstat, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import { parse } from '@babel/parser';
import { traverseFast } from '@babel/types';

import { optionalFile } from './project.ts';

import type { StringLiteral } from '@babel/types';
import type { Plugin } from 'vite';

async function imageFile(root: string, folder: string, id: string): Promise<string | undefined> {
    if (! /^\/[^/?#\\\0][^?#\\\0]*\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(id)) {
        return;
    }

    const file = join(folder, id.slice(1));
    const path = relative(root, file);

    if (path.split('/').some((part) => part.startsWith('.')) || id.split('/').includes('..')) {
        return;
    }

    const info = await lstat(file).catch(() => undefined);

    if (info?.isFile() && (await realpath(file)) === file) {
        return file;
    }
}

// An icon sheet is one public file with many icons. The page can compose the name of an icon, so
// find the files that the script names and keep them whole.
export async function iconSheets(
    root: string,
    directory: string | false = 'public',
    script: string,
): Promise<Record<string, string> | undefined> {
    const sheets: Record<string, string> = {};

    for (const [, path] of script.matchAll(/["'`}]\/?([\w@./-]+\.svg)(?=["'`#])/g)) {
        const id = '/' + path;
        const file = directory && (await imageFile(root, resolve(root, directory), id));
        const sheet = file && (await optionalFile(root, relative(root, file)));

        if (sheet && /<symbol|\sid=/.test(sheet)) {
            sheets[id] = sheet;
        }
    }

    return Object.keys(sheets).length ? sheets : undefined;
}

function imageSources(code: string): StringLiteral[] {
    const images: StringLiteral[] = [];
    const tree = parse(code, {
        sourceType: 'module',
        plugins: ['jsx', 'typescript', 'decorators-legacy'],
    });

    traverseFast(tree, (node) => {
        if (
            node.type !== 'JSXOpeningElement' ||
            node.name.type !== 'JSXIdentifier' ||
            node.name.name !== 'img'
        ) {
            return;
        }

        for (const attr of node.attributes) {
            if (
                attr.type === 'JSXAttribute' &&
                attr.name.name === 'src' &&
                attr.value?.type === 'StringLiteral'
            ) {
                images.push(attr.value);
            }
        }
    });

    return images;
}

// The sandbox cannot request a public URL. Pass the individual image to Vite's
// library build so it is inlined just like a relative import.
export function publicImages(root: string, directory: string | false = 'public'): Plugin {
    const folder = directory && resolve(root, directory);

    return {
        name: 'penbend-public-images',
        enforce: 'pre',
        async resolveId(id, importer) {
            if (folder && importer && /\.vue(?:\?|$)/i.test(importer)) {
                return imageFile(root, folder, id);
            }
        },
        // Vue compiles template images into imports. JSX keeps literal URLs.
        async transform(code, id) {
            if (
                ! folder ||
                ! /\.[jt]sx$/.test(id) ||
                id.includes('/node_modules/') ||
                ! code.includes('<img')
            ) {
                return;
            }

            const imports: string[] = [];
            let updated = code;

            for (const image of imageSources(code).reverse()) {
                const file = await imageFile(root, folder, image.value);

                if (! file || image.start == null || image.end == null) {
                    continue;
                }

                const alias = '__penbendImage' + imports.length;
                imports.push('import ' + alias + ' from ' + JSON.stringify(file));
                updated =
                    updated.slice(0, image.start) + '{' + alias + '}' + updated.slice(image.end);
            }

            if (imports.length) {
                return updated + '\n' + imports.join('\n');
            }
        },
    };
}
