// Folders with packages, build results and data.
const ignored = new Set([
    'node_modules',
    'vendor',
    'dist',
    'storage',
    'build',
    'coverage',
    'target',
    'out',
]);

export function inProject(path: string): boolean {
    return path
        .toLowerCase()
        .split(/[\\/]/)
        .every((part) => part && ! part.startsWith('.') && ! ignored.has(part));
}

// Folders with the texts of a project in more languages.
export const languageFolders = new Set([
    'locale',
    'locales',
    'lang',
    'langs',
    'language',
    'languages',
    'i18n',
    'messages',
    'translations',
]);
