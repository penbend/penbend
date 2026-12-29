import { posix } from 'node:path';

import { isPage } from './scan.ts';

const imports = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g;
const laterImports = /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?(['"`])([^'"`$]+)\1/g;

// The names that an import can have for a file: with and without its extension, or its folder.
function namesOf(path: string): string[] {
    const name = path.replace(/\.\w+$/, '');

    return [path, name, name.replace(/\/index$/, '')];
}

function sharedLength(first: string, second: string): number {
    const parts = second.split('/');

    return first.split('/').findIndex((part, index) => part !== parts[index]);
}

// An application loads a page when a person opens it. A dialog can load later too, and that does no
// harm, because a search finds each page and each component.
function loadedLater(components: Map<string, string>, scripts: Map<string, string>): Set<string> {
    const names = new Map<string, string>();

    for (const path of components.keys()) {
        if (/\.(vue|[jt]sx)$/.test(path)) {
            namesOf(path).forEach((name) => names.set(name, path));
        }
    }

    function locate(name: string, importer: string): string | undefined {
        if (name.startsWith('.')) {
            return names.get(posix.join(posix.dirname(importer), name));
        }

        // An alias stands for a folder, such as @/users/List.vue and @users/List.vue.
        const known = name.replace(/^\W+/, '');
        const below = known.replace(/^[^/]*\//, '');
        const ends = [known, ...(below.includes('/') ? [below] : [])].filter((end) =>
            end.includes('/'),
        );
        const found = ends
            .map((end) => Array.from(names.keys()).filter((path) => path.endsWith('/' + end)))
            .find((paths) => paths.length);

        // Two applications can have a file with the same name.
        return names.get(
            found?.sort(
                (first, second) => sharedLength(second, importer) - sharedLength(first, importer),
            )[0] ?? '',
        );
    }

    const found = [...components, ...scripts].flatMap(([file, text]) =>
        Array.from(text.matchAll(laterImports), ([, , name]) => locate(name, file)),
    );

    return new Set(found.filter((path) => path !== undefined));
}

// Find the pages of a project: what its application loads later, and what stands in a folder with
// pages. Such a folder also holds the parts of these pages, and a page imports its parts. The root
// component of an application can import its pages, so it does not count.
export function pagesOf(files: Map<string, string>, scripts = new Map<string, string>()): string[] {
    const later = loadedLater(files, scripts);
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

    return [...later, ...pages.filter((path) => ! later.has(path) && ! isUsed(path))];
}
