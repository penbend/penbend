// One application of a project. A project with more start files has more of them, for example a
// shop and its admin panel, and each one has its own pages and its own styles.
export interface App {
    name: string;
    start: string;
    // The files in this folder belong to the application. All other files are shared.
    folder: string;
    css?: string;
    // The HTML file of the project that loads the start file. Without one, a server sends that page.
    html?: string;
}

// The files of a project, by a path that starts with its name.
interface AppFiles {
    name: string;
    apps?: App[];
    entries: { path: string }[];
}

// A project with one application needs no choice, and its layers do not name it.
export function appsOf({ apps = [] }: AppFiles): App[] {
    return apps.length > 1 ? apps : [];
}

function inside(catalog: AppFiles, app: App, path: string): boolean {
    return path.startsWith(catalog.name + '/' + app.folder + '/');
}

// The application that owns a file. Other applications can share a file outside their folders.
export function appOf(catalog: AppFiles, path: string): App | undefined {
    const [first, second] = appsOf(catalog)
        .filter((app) => inside(catalog, app, path))
        .sort((left, right) => right.folder.length - left.folder.length);

    return first?.folder === second?.folder ? undefined : first;
}

const largest = new WeakMap<AppFiles, App | undefined>();

// The application with the most files is the best first choice.
export function largestApp(catalog: AppFiles): App | undefined {
    if (largest.has(catalog)) {
        return largest.get(catalog);
    }

    const sizes = appsOf(catalog).map((app) => ({
        app,
        size: catalog.entries.filter(({ path }) => appOf(catalog, path) === app).length,
    }));

    const app = sizes.sort((left, right) => right.size - left.size)[0]?.app;
    largest.set(catalog, app);

    return app;
}
