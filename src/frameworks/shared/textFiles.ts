import { existsSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';

import { parse, parseExpression } from '@babel/parser';

import { projectFiles } from './files.ts';
import { type Project } from './project.ts';
import { languageFolders } from './projectPaths.ts';
import { holdsText } from './scan.ts';
import { readBindings, type SourceFile, type TextFiles } from './textPlaces.ts';

import type { ExportDefaultDeclaration } from '@babel/types';

function parseFile(file: string, code: string): SourceFile['body'] {
    if (extname(file) === '.json') {
        // Read the data like the default export of a script.
        const declaration = parseExpression(code);

        return [{ type: 'ExportDefaultDeclaration', declaration } as ExportDefaultDeclaration];
    }

    return parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program.body;
}

// The scripts beside a component can have its classes, such as the variants of a button. Their
// addresses need no build.
export async function scriptsBeside(
    file: string,
    code: string,
    source: (file: string) => string | Promise<string>,
): Promise<string> {
    const found = Array.from(
        code.matchAll(/\bfrom\s*["'](\.{1,2}(?:\/[^"']*)?)["']/g),
        async ([, address]) => {
            const path = join(dirname(file), address);
            const names = ['', '.ts', '.js', '.tsx', '/index.ts', '/index.js'];

            for (const name of names.map((end) => path + end)) {
                if (/\.[jt]sx?$/.test(name) && existsSync(name)) {
                    return source(name);
                }
            }

            return '';
        },
    );

    return (await Promise.all(found)).join('\n');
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
        const paths = (await projectFiles(root)).filter((path) => {
            const folders = path.split('/').slice(0, -1);

            return (
                /\.(ts|js|json)$/.test(path) && folders.some((name) => languageFolders.has(name))
            );
        });
        const files = await Promise.all(paths.map((path) => read(join(root, path))));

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
