import { posix } from 'node:path';

import { isPage } from './scan.ts';

const imports = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g;

// The names that an import can have for a file: with and without its extension, or its folder.
function namesOf(path: string): string[] {
    const name = path.replace(/\.\w+$/, '');

    return [path, name, name.replace(/\/index$/, '')];
}

// Find the pages of a project. A folder of pages also holds the parts of these pages, and a page
// imports its parts. The root component of an application can import its pages, so it does not
// count.
export function pagesOf(files: Map<string, string>): string[] {
    const pages = Array.from(files.keys()).filter(isPage);
    const used = new Set<string>();

    for (const path of files.keys()) {
        if (! /(^|\/)(pages|views)\//i.test(path)) {
            continue;
        }

        for (const [, name] of files.get(path)!.matchAll(imports)) {
            // An alias of the project, such as @/pages/Row.vue, takes the place of a folder.
            used.add(
                name.startsWith('.')
                    ? posix.join(posix.dirname(path), name)
                    : name.replace(/^[^/]*/, '*'),
            );
        }
    }

    function isUsed(path: string): boolean {
        const folders = path.split('/').slice(0, -1);

        return namesOf(path).some(
            (name) =>
                used.has(name) ||
                folders.some((_, index) =>
                    used.has(
                        '*/' +
                            name
                                .split('/')
                                .slice(index + 1)
                                .join('/'),
                    ),
                ),
        );
    }

    return pages.filter((path) => ! isUsed(path));
}
