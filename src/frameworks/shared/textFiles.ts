import { glob } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

import { parse, parseExpression } from '@babel/parser';

import { type Project } from './project.ts';
import { holdsText } from './scan.ts';
import { readBindings, type SourceFile, type TextFiles } from './textPlaces.ts';

import type { ExportDefaultDeclaration } from '@babel/types';

const languageFolders = 'locale,locales,lang,langs,language,languages,i18n,messages,translations';

function parseFile(file: string, code: string): SourceFile['body'] {
    if (extname(file) === '.json') {
        // Read the data like the default export of a script.
        const declaration = parseExpression(code);

        return [{ type: 'ExportDefaultDeclaration', declaration } as ExportDefaultDeclaration];
    }

    return parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program.body;
}

// Read only the files that a text can come from: the imports of the component
// and the language files of the project. Each file is read once.
export function textFiles(
    { root }: Project,
    resolve: (specifier: string, importer: string) => Promise<string | undefined>,
    source: (file: string, path: string) => Promise<string>,
): TextFiles {
    const opened = new Map<string, Promise<SourceFile | undefined>>();
    let languages: Promise<SourceFile[]> | undefined;

    async function load(file: string): Promise<SourceFile | undefined> {
        const path = relative(root, file);

        if (! holdsText(path)) {
            return;
        }

        try {
            const code = await source(file, path);
            const body = parseFile(file, code);

            return { path, file, code, body, bindings: readBindings(body) };
        } catch {
            return undefined; // The project's own plugins can support more syntax.
        }
    }

    function read(file: string): Promise<SourceFile | undefined> {
        if (! opened.has(file)) {
            opened.set(file, load(file));
        }

        return opened.get(file)!;
    }

    async function findLanguages(): Promise<SourceFile[]> {
        const pattern = `**/{${languageFolders}}/**/*.{ts,js,json}`;
        const paths: string[] = [];

        for await (const path of glob(pattern, {
            cwd: root,
            exclude: (path) => ! holdsText(join(path, 'x.ts')),
        })) {
            paths.push(path);
        }

        const files = await Promise.all(paths.sort().map((path) => read(join(root, path))));

        return files.filter((file) => file !== undefined);
    }

    return {
        async open(specifier, importer) {
            const file = await resolve(specifier, importer);

            return file ? read(file) : undefined;
        },
        languages: () => (languages ??= findLanguages()),
    };
}
