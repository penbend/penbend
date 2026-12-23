import { lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { capabilities, isReact } from '../adapter.ts';
import { optionalFile, sourcePath } from './project.ts';
import { canPreview, indexable } from './scan.ts';

import type { Project } from './project.ts';
import type { Plugin } from 'vite';

export interface Start {
    path: string;
    page: string;
    // The reason that the previews have to show their components without the application.
    problem?: string;
}

// Find the file that the project's page loads first.
export async function startFile(root: string): Promise<Start | undefined> {
    const page = await optionalFile(root, 'index.html');
    const source = /<script\b[^>]*\ssrc=["']\.?\/?([^"'?]+)["']/i.exec(page ?? '')?.[1];
    const paths = [source, 'src/main.ts', 'src/main.js', 'src/main.tsx', 'src/main.jsx'];

    for (const path of paths) {
        if (path && canPreview(path) && (await optionalFile(root, path)) !== undefined) {
            return { path, page: page ?? '<div id="app"></div><div id="root"></div>' };
        }
    }
}

// Build the start file into the preview. The frame decides when it runs.
export function startCode(root: string, { path, page, problem }: Start): string {
    const settings = JSON.stringify({ page, problem }).slice(1);

    return problem
        ? '{' + settings
        : '{load:()=>import(' + JSON.stringify(join(root, path)) + '),' + settings;
}

// One file in the project holds a sample answer for each request to its server.
export const answersPath = 'penbend.data.json';

export async function readAnswers(root: string): Promise<Record<string, unknown> | undefined> {
    const text = await optionalFile(root, answersPath);

    if (text === undefined && ! (await lstat(join(root, answersPath)).catch(() => undefined))) {
        return;
    }

    try {
        const answers = JSON.parse(text ?? '');

        if (answers && typeof answers === 'object' && ! Array.isArray(answers)) {
            return answers;
        }
    } catch {
        // Report the same problem for a file that is not readable and for other values.
    }

    throw new Error(
        'Correct ' + answersPath + '. It must be a file with one JSON object, under 500 KB.',
    );
}

const captured = '\0penbend-start:';

// Give the project's own code a mount function that hands its application to the preview.
// This is the only place that decides how an application starts, for every router and store.
export function captureStart(entry: string): Plugin {
    return {
        name: 'penbend-start',
        enforce: 'pre',
        resolveId(id, importer): string | undefined {
            if (
                (id === 'vue' || id === 'react-dom/client') &&
                importer &&
                importer !== entry &&
                isAbsolute(importer) &&
                ! /[\\/]node_modules[\\/]|\.vue(\?|$)/.test(importer)
            ) {
                return captured + id;
            }
        },
        load(id): string | undefined {
            if (id === captured + 'vue') {
                return [
                    'export * from "vue"',
                    'export const createApp = (...args) => window.$canvasCreateApp(...args)',
                    'export const createSSRApp = createApp',
                ].join('\n');
            }

            if (id === captured + 'react-dom/client') {
                return [
                    'export const createRoot = (container) => window.$canvasCreateRoot(container)',
                    'export const hydrateRoot = (container, tree) => {',
                    '    const root = createRoot(container)',
                    '    root.render(tree)',
                    '    return root',
                    '}',
                    'export default { createRoot, hydrateRoot }',
                ].join('\n');
            }
        },
    };
}

const later = '\0penbend-later:';

// An application can load hundreds of pages later, and shows one or two of them. Leave them
// out of the build. The frame names the pages that it opens, and the editor asks for these.
export function leaveOutPages(project: Project, component: string, pages: string[]): Plugin {
    return {
        name: 'penbend-later',
        enforce: 'pre',
        async resolveId(id, importer, { kind }): Promise<string | undefined> {
            if (kind !== 'dynamic-import' || ! importer) {
                return;
            }

            const file = (await this.resolve(id, importer, { skipSelf: true }))?.id;

            if (! file || file === component || ! isAbsolute(file)) {
                return;
            }

            const path = sourcePath(project, file);

            if (indexable(path) && capabilities(path) && ! pages.includes(path)) {
                return later + path;
            }
        },
        load(id): string | undefined {
            if (! id.startsWith(later)) {
                return;
            }

            const path = id.slice(later.length);

            return [
                'window.$canvasOpenPage(' + JSON.stringify(path) + ')',
                'export default ' + (isReact(path) ? '() => null' : '{ render: () => null }'),
            ].join('\n');
        },
    };
}
