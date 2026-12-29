import { lstat, readdir } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, posix } from 'node:path';

import { capabilities, isReact } from '../adapter.ts';
import { statements } from './bindings.ts';
import { exactly, packagesOf } from './filters.ts';
import { optionalFile, sourcePath } from './project.ts';
import { canPreview, holdsText, indexable, isPage, isRoot } from './scan.ts';

import type { Project } from './project.ts';
import type { Plugin } from 'vite';

export interface Start {
    path: string;
    page: string;
    // The reason that the previews have to show their components without the application.
    problem?: string;
}

// What the frame has to know about the component that it shows.
interface Shown {
    isPage: boolean;
    // The page that the application opens, by the name that a server has for it.
    opens?: string;
    // The application opens the component itself.
    isOpened: boolean;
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

// A server names a page by its place in the folder with all pages.
export function pageName(path: string): string | undefined {
    return isPage(path) ? /(?:^|\/)(?:pages|views)\/(.+)\.\w+$/i.exec(path)?.[1] : undefined;
}

// Without a page of its own, a component gets the first page. The layout of that page can provide
// what the component needs.
async function firstPage(root: string, start: string): Promise<string | undefined> {
    for (const folder of ['pages', 'Pages', 'views', 'Views']) {
        const files = await readdir(join(root, posix.dirname(start), folder), {
            recursive: true,
        }).catch(() => []);
        const names = files
            .map((file) => file.replaceAll('\\', '/'))
            .filter((file) => pageName(folder + '/' + file))
            .sort((first, second) => {
                const depth = first.split('/').length - second.split('/').length;

                return depth || first.localeCompare(second);
            });

        if (names.length) {
            return pageName(folder + '/' + names[0]);
        }
    }
}

export async function shownIn(root: string, start: Start, path: string): Promise<Shown> {
    const own = pageName(path);

    return {
        isPage: isPage(path),
        opens: own ?? (await firstPage(root, start.path)),
        isOpened: own !== undefined,
    };
}

// Build the start file into the preview. The frame decides when it runs.
export function startCode(root: string, { path, page, problem }: Start, shown: Shown): string {
    const settings = JSON.stringify({ page, problem, ...shown }).slice(1);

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
const inPackage = '?package';

// The functions that start an application, with the preview in the place of the original.
function mountFunctions(id: string, isPackage: boolean): string {
    const isVue = id === 'vue';
    const name = isVue ? 'createApp' : 'createRoot';
    const preview = 'window.$canvas' + name.charAt(0).toUpperCase() + name.slice(1);
    // A package can also start an application of its own, such as a message. The one that reads
    // the page of the server starts the application of the project.
    const mount = isPackage
        ? '(window.$canvasStart?.isRead ? ' + preview + ' : original.' + name + ')'
        : preview;

    return [
        'import * as original from ' + JSON.stringify(id),
        'export * from ' + JSON.stringify(id),
        `export const ${name} = (...given) => ${mount}(...given)`,
        ...(isVue
            ? ['export const createSSRApp = createApp']
            : [
                  'export const hydrateRoot = (container, tree) => {',
                  '    const root = createRoot(container)',
                  '    root.render(tree)',
                  '    return root',
                  '}',
                  'export default { createRoot, hydrateRoot }',
              ]),
    ].join('\n');
}

// Give the project a mount function that hands its application to the preview.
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
                    ! /\.vue(\?|$)/.test(importer)
                ) {
                    return captured + id + (packages.test(importer) ? inPackage : '');
                }
            },
        },
        load: {
            filter: { id: /^\0/ },
            handler(id): string | undefined {
                if (id.startsWith(captured)) {
                    const name = id.slice(captured.length).replace(inPackage, '');

                    return mountFunctions(name, id.endsWith(inPackage));
                }
            },
        },
    };
}

const own = '\0penbend-page';

// The application imports the page on the canvas itself. Give it one that follows the draft.
export function showInApp(component: string, entry: string): Plugin {
    const name = basename(component, extname(component));

    return {
        name: 'penbend-page',
        enforce: 'pre',
        async resolveId(id, importer): Promise<string | undefined> {
            if (! importer || importer === entry || importer === own || ! id.includes(name)) {
                return;
            }

            const file = (await this.resolve(id.replace(eager, ''), importer, { skipSelf: true }))
                ?.id;

            return file === component ? own : undefined;
        },
        load: {
            filter: { id: exactly(own) },
            handler(): string {
                const source = JSON.stringify(component);

                return [
                    'import * as page from ' + source,
                    'export * from ' + source,
                    'export default window.$canvasInApp(page.default)',
                ].join('\n');
            },
        },
    };
}

const later = '\0penbend-later:';
const listed = '\0penbend-listed:';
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

function scriptOf(path: string, code: string): string {
    return path.endsWith('.vue')
        ? Array.from(
              code.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g),
              ([, text]) => text,
          ).join('\n')
        : code;
}

// The names that a file imports from another one, if each of them can be a component. A page can also
// export other values, and then the file that imports them needs the page itself.
function componentNames(code: string, source: string): string[] | undefined {
    const names: string[] = [];

    for (const statement of statements(code)) {
        if (! ('source' in statement) || statement.source?.value !== source) {
            continue;
        }

        const items = 'specifiers' in statement ? statement.specifiers : undefined;

        if (! items?.length) {
            return;
        }

        for (const item of items) {
            if (item.type === 'ImportDefaultSpecifier') {
                names.push('default');
            } else if (item.type === 'ImportSpecifier') {
                names.push(item.imported.type === 'Identifier' ? item.imported.name : '');
            } else if (item.type === 'ExportSpecifier') {
                names.push(item.local.name);
            } else {
                return;
            }
        }
    }

    const areComponents = names.every((name) => /^(default|[A-Z]\w*[a-z]\w*)$/.test(name));

    return names.length && areComponents ? [...new Set(names)] : undefined;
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
    const isAlone = !! pages && ! isPage(sourcePath(project, component));

    // A router can import all pages at once. It is a script, or the root component of the app.
    async function listedPage(
        id: string,
        importer: string,
        locate: () => Promise<string | undefined>,
    ): Promise<string | undefined> {
        const from = isAbsolute(importer) ? sourcePath(project, importer) : '';
        const isList = from === start || isRoot(from) || ! capabilities(from);

        if (! isAlone || ! isList || ! holdsText(from.replace(/\.vue$/, '.js'))) {
            return;
        }

        const file = await locate();

        if (! file || ! isAbsolute(file) || ! omits(file, true)) {
            return;
        }

        const code = await optionalFile(project.root, from);
        const names = code && componentNames(scriptOf(from, code), id);

        return names && listed + names.join(',') + ':' + sourcePath(project, file);
    }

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

            if (importer && kind === 'import-statement' && ! now) {
                return listedPage(
                    id,
                    importer,
                    async () => (await this.resolve(id, importer, { skipSelf: true }))?.id,
                );
            }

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
                if (id.startsWith(listed)) {
                    const [names, path] = id.slice(listed.length).split(/:(.*)/s);
                    const empty = isReact(path) ? '() => null' : '{ render: () => null }';

                    return names
                        .split(',')
                        .map((name) =>
                            name === 'default'
                                ? 'export default ' + empty
                                : 'export const ' + name + ' = ' + empty,
                        )
                        .join('\n');
                }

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
