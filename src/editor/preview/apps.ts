import { shallowReactive } from 'vue';

import { type App, appOf, appsOf, largestApp } from '../../core/apps.ts';
import { browserKey } from '../../core/browserStorage.ts';

import type { Instance } from '../../core/model';
import type { AppInput } from '../../frameworks/shared/apps.ts';
import type { Catalog } from './vite.ts';

// The last catalog of each project. A layer only keeps the start file of its application.
const catalogs = shallowReactive(new Map<string, Catalog>());
const chosenApps = shallowReactive(new Map<string, string>());
const storage = browserKey('styles');
const chosenStyles = shallowReactive(new Map<string, string>(savedStyles()));

function savedStyles(): [string, string][] {
    try {
        return Object.entries(JSON.parse(localStorage.getItem(storage) ?? '{}'));
    } catch {
        return [];
    }
}

interface ProjectNames {
    of: (id: string) => string[];
    add: (id: string, names: string[]) => void;
    forget: (id: string) => boolean;
}

// Names that belong to a project. After a reload, the first build has the last ones at once.
function projectNames(kind: string): ProjectNames {
    const key = browserKey(kind);
    const projects = new Map<string, string[]>(saved());

    function saved(): [string, string[]][] {
        try {
            return Object.entries(JSON.parse(localStorage.getItem(key) ?? '{}'));
        } catch {
            return [];
        }
    }

    function save(): void {
        const recent = Array.from(projects, ([id, names]) => [id, names.slice(-50)]);

        try {
            localStorage.setItem(key, JSON.stringify(Object.fromEntries(recent)));
        } catch {
            // The next visit needs one more build.
        }
    }

    return {
        of: (id) => projects.get(id) ?? [],
        add(id, names) {
            projects.set(id, [...new Set([...(projects.get(id) ?? []), ...names])]);
            save();
        },
        forget(id) {
            const isKnown = projects.delete(id);
            save();

            return isKnown;
        },
    };
}

export function rememberCatalog(catalog: Catalog): void {
    catalogs.set(catalog.id, catalog);
}

// Without its server, an application can stop at its start. The next builds do not need it then, and
// take a part of the time.
const stopped = projectNames('stopped');

export function rememberStop(source: Instance): void {
    const { start } = runningApp(source) ?? {};

    if (start) {
        stopped.add(source.vite!, [start]);
    }
}

// A person refreshed the previews or gave an answer of the server, so the application can start.
export function forgetStops(id: string): boolean {
    return stopped.forget(id);
}

export function currentApp(catalog: Catalog): App | undefined {
    const start = chosenApps.get(catalog.id);

    return appsOf(catalog).find((app) => app.start === start) ?? largestApp(catalog);
}

export function chooseApp({ id }: Catalog, start: string): void {
    chosenApps.set(id, start);
}

function stylesKey({ id }: Catalog, app?: App): string {
    return id + (app ? '@' + app.start : '');
}

export function foundStyles(catalog: Catalog, app = currentApp(catalog)): string | undefined {
    return app?.css ?? catalog.css ?? (app ? undefined : catalog.apps?.[0]?.css);
}

export function stylesOf(catalog: Catalog, app = currentApp(catalog)): string | undefined {
    return chosenStyles.get(stylesKey(catalog, app)) ?? foundStyles(catalog, app);
}

export function chooseStyles(catalog: Catalog, css: string): void {
    chosenStyles.set(stylesKey(catalog, currentApp(catalog)), css);

    try {
        localStorage.setItem(storage, JSON.stringify(Object.fromEntries(chosenStyles)));
    } catch {
        // Each layer also keeps its styles in the design.
    }
}

export function projectSource(catalog: Catalog, path: string, exportName?: string): Instance {
    const app = appOf(catalog, path) ?? currentApp(catalog);

    return {
        vite: catalog.id,
        path,
        exportName,
        stylesheet: stylesOf(catalog, app),
        ...(app && { app: app.start }),
        values: {},
    };
}

export function appFor(catalog: Catalog, { app: start, path }: Instance): App | undefined {
    const app = appsOf(catalog).find((item) => item.start === start);

    // A design can be older than the applications of its project.
    return app ?? appOf(catalog, path) ?? largestApp(catalog);
}

export function appName(source: Instance): string | undefined {
    const catalog = source.app && catalogs.get(source.vite ?? '');

    return catalog ? appFor(catalog, source)?.name : undefined;
}

// The stylesheet for a build. The server knows the one of the connection.
export function stylesheetFor(source: Instance): string | undefined {
    const catalog = catalogs.get(source.vite ?? '');

    if (! catalog) {
        return source.app && source.stylesheet;
    }

    const css = stylesOf(catalog, appFor(catalog, source)) ?? source.stylesheet;

    return css === catalog.css ? undefined : css;
}

// The application that runs around a component. A setup file of the project replaces it.
function runningApp(source: Instance): App | undefined {
    const catalog = catalogs.get(source.vite ?? '');

    if (! catalog || catalog.setup) {
        return;
    }

    return appFor(catalog, source) ?? catalog.apps?.[0];
}

// A build leaves out the pages that an application does not open. Remember the pages that the
// previews of each project opened, so the next builds have them.
const projectPages = projectNames('pages');

export function openedPages(source: Instance): string[] {
    return projectPages.of(source.vite!);
}

export function rememberPages(source: Instance, paths: string[]): void {
    projectPages.add(source.vite!, paths);
}

// What a build needs to know about the application.
export function appInput(source: Instance): AppInput | undefined {
    const stylesheet = stylesheetFor(source);
    const { start, html } = runningApp(source) ?? {};

    if (! start || stopped.of(source.vite!).includes(start)) {
        return stylesheet ? { stylesheet } : undefined;
    }

    return { stylesheet, start, html, pages: openedPages(source) };
}
