import { lstat } from 'node:fs/promises';
import { isAbsolute, join, posix } from 'node:path';

import { capabilities, isReact } from '../adapter.ts';
import { exactly, packagesOf } from './filters.ts';
import { optionalFile, sourcePath } from './project.ts';
import { canPreview, indexable, isPage } from './scan.ts';

import type { Project } from './project.ts';
import type { Plugin } from 'vite';

export interface Start {
    path: string;
    page: string;
    // The reason that the previews have to show their components without the application.
    problem?: string;
}

// The first script of a page starts its application.
export function startSource(page: string, folder = '.'): string | undefined {
    const source = /<script\b[^>]*\ssrc=["']([^"'?]+)["']/i.exec(page)?.[1];

    return source?.startsWith('/') ? source.slice(1) : source && posix.join(folder, source);
}

const emptyPage = '<div id="app"></div><div id="root"></div>';

// Find the file that the project's page loads first.
export async function startFile(project: Project): Promise<Start | undefined> {
    const { root, app } = project;

    if (app) {
        return { path: app.start, page: app.page ?? emptyPage };
    }

    const page = await optionalFile(root, 'index.html');
    const source = startSource(page ?? '');
    const paths = [source, 'src/main.ts', 'src/main.js', 'src/main.tsx', 'src/main.jsx'];

    for (const path of paths) {
        if (path && canPreview(path) && (await optionalFile(root, path)) !== undefined) {
            return { path, page: page ?? emptyPage };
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
export function captureStart(entry: string, root: string): Plugin {
    const packages = packagesOf(root);

    return {
        name: 'penbend-start',
        enforce: 'pre',
        resolveId: {
            filter: { id: /^(vue|react-dom\/client)$/ },
            handler(id, importer): string | undefined {
                if (
                    (id === 'vue' || id === 'react-dom/client') &&
                    importer &&
                    importer !== entry &&
                    isAbsolute(importer) &&
                    ! packages.test(importer) &&
                    ! /\.vue(\?|$)/.test(importer)
                ) {
                    return captured + id;
                }
            },
        },
        load: {
            filter: { id: /^\0/ },
            handler(id): string | undefined {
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
        },
    };
}

const later = '\0penbend-later:';
const eager = '?penbend-page';
const list =
    /import\.meta\.glob\s*(?:<[^()]*>)?\(\s*(\[[^\]]*\]|'[^']*'|"[^"]*")\s*,\s*\{([^}]*)\}/g;

// A start file often lists all pages of the application, and loads them at once. Mark these
// imports, so that the build can tell them from the components that the start file needs.
function markPages(code: string): string {
    return code.replace(list, (call, files: string, options: string) =>
        /\.(vue|jsx|tsx)\b/.test(files) &&
        /\beager\s*:\s*true\b/.test(options) &&
        ! /\bquery\s*:/.test(options)
            ? call.replace(/\{(?=[^{]*$)/, '{ query: ' + JSON.stringify(eager) + ',')
            : call,
    );
}

// An application can have hundreds of pages, and a component needs none of them. Leave them out of
// the build. A component can load a part later, and then the frame asks for it. Only a canvas
// can ask again, so another build has all the parts that the application loads later. Parts that
// the start file loads at once can have a name in the whole application, so they always stay.
export function leaveOutPages(
    project: Project,
    component: string,
    start: string,
    pages?: string[],
): Plugin {
    const opened = pages ?? project.app?.pages;

    function omits(file: string, now: boolean): boolean {
        const path = sourcePath(project, file);

        return (
            file !== component &&
            path !== start &&
            (now ? isPage(path) : indexable(path)) &&
            !! capabilities(path) &&
            ! opened!.includes(path)
        );
    }

    return {
        name: 'penbend-later',
        enforce: 'pre',
        transform: {
            filter: { id: exactly(join(project.root, start)) },
            handler(code, id): string | undefined {
                return opened && id === join(project.root, start) ? markPages(code) : undefined;
            },
        },
        async resolveId(id, importer, { kind }): Promise<string | undefined> {
            const now = id.endsWith(eager);

            if (! importer || (! now && (kind !== 'dynamic-import' || ! pages))) {
                return;
            }

            const source = now ? id.slice(0, -eager.length) : id;
            const file = (await this.resolve(source, importer, { skipSelf: true }))?.id;

            if (! file || ! isAbsolute(file) || ! omits(file, now)) {
                return now ? file : undefined;
            }

            return later + (now ? eager : '') + sourcePath(project, file);
        },
        load: {
            filter: { id: /^\0/ },
            handler(id): string | undefined {
                if (! id.startsWith(later)) {
                    return;
                }

                const now = id.startsWith(later + eager);
                const path = id.slice(later.length + (now ? eager.length : 0));
                // The page that the application opens is out of sight.
                const open =
                    pages && ! isPage(path)
                        ? 'window.$canvasOpenPage(' + JSON.stringify(path) + ')'
                        : '';

                // The application has all these pages, but it only opens the one that it renders.
                if (now) {
                    return 'export default () => {' + open + '; return null }';
                }

                return [
                    open,
                    'export default ' + (isReact(path) ? '() => null' : '{ render: () => null }'),
                ].join('\n');
            },
        },
    };
}
