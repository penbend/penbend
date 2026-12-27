import { shallowRef } from 'vue';

import { type App, appsOf } from '../../core/apps';
import { errorMessage } from '../../core/utilities.ts';
import { type NestedValues } from '../../frameworks/shared/nested';
import { createdComponents, type Structure } from '../../frameworks/shared/structure';
import { definitionsIn } from '../componentFocus.ts';
import {
    appInput,
    forgetStops,
    openedPages,
    projectSource,
    rememberCatalog,
    rememberPages,
} from './apps.ts';
import { documentWith, sandboxDocument, sandboxStyles } from './document';
import {
    activate,
    completeOutline,
    keyFor,
    type Preview,
    previewFor,
    previews,
    refreshing,
    rememberVariant,
    restoreFailures,
    restorePaused,
} from './session';

import type { Creation } from '../../core/creation.ts';
import type { Instance, Layer } from '../../core/model';
import type { StyleSource } from '../../core/styleSource';
import type { Entry } from '../../frameworks/shared/scan';

export interface Catalog {
    linkedSources?: string[];
    stack?: string[];
    interrupted?: {
        id: string;
        files: {
            path: string;
            before: string | null;
            state: 'original' | 'updated' | 'conflict';
        }[];
    };
    pending?: {
        fingerprint: string;
        files: { path: string; state: 'created' | 'ready' | 'conflict' | 'missing' }[];
    };
    folders: string[];
    writable: boolean;
    id: string;
    name: string;
    config?: string;
    setup?: string;
    css?: string;
    apps?: App[];
    entries: Entry[];
    skipped: number;
}

export class ReviewConflict extends Error {}

export class StaleFile extends ReviewConflict {
    readonly disk: string;
    constructor(message: string, disk: string) {
        super(message);
        this.disk = disk;
    }
}

async function request<T>(url: string, body?: object, signal?: AbortSignal): Promise<T> {
    const response = await fetch(url, {
        signal,
        method: body ? 'POST' : 'GET',
        headers: {
            Accept: 'application/json',
            ...(typeof location !== 'undefined' && location.pathname.startsWith('/files/')
                ? { 'X-Design-File': location.pathname.slice(7) }
                : {}),
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN':
                document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')!.content,
        },
        body: body ? JSON.stringify(body) : undefined,
    });

    if (response.status === 419) {
        throw new Error('Session expired. Reload the editor and reconnect.');
    }

    const result = await response.json();

    if (response.status === 409 && typeof result.disk === 'string') {
        throw new StaleFile(result.error, result.disk);
    }

    if (response.status === 409) {
        throw new ReviewConflict(result.error || result.message);
    }

    if (! response.ok) {
        throw new Error(result.error || result.message || 'Vite could not load this project.');
    }

    return result;
}

export const localCatalog = shallowRef<Catalog>();
// Opening a managed canvas starts the library and preview restore together.
// Share only an in-flight read so the next refresh still checks the filesystem.
const loading = new Map<string, Promise<Catalog>>();
export const selectedRoot = shallowRef('');

export function selectRoot(id: string): void {
    selectedRoot.value = id;
}

export function loadCatalog(id = selectedRoot.value): Promise<Catalog> {
    const key = selectedRoot.value ? id : '';

    if (! loading.has(key)) {
        const url = '/vite-project' + (key ? '?id=' + encodeURIComponent(key) : '');
        loading.set(
            key,
            request<Catalog>(url)
                .then((catalog) => {
                    rememberCatalog(catalog);

                    return catalog;
                })
                .finally(() => loading.delete(key)),
        );
    }

    return loading.get(key)!;
}

type ViteResult = Pick<
    Preview,
    | 'styleSources'
    | 'entry'
    | 'colors'
    | 'palette'
    | 'measures'
    | 'version'
    | 'theme'
    | 'dependencies'
    | 'watched'
    | 'diagnostics'
    | 'start'
    | 'answers'
    | 'images'
    | 'parts'
> & { js: string; css: string; exportName?: string };

function projectPath(source: Instance): string {
    return source.path.split('/').slice(1).join('/');
}

function previewDocument({ js, css }: Pick<ViteResult, 'js' | 'css'>, scope = ''): string {
    const theme = /^\[data-theme=["']?([\w-]+)["']?\]$/.exec(scope)?.[1];
    let setup = '';

    if (theme) {
        setup = 'document.documentElement.dataset.theme = ' + JSON.stringify(theme);
    } else if (/^\.[\w-]+$/.test(scope)) {
        setup = 'document.documentElement.classList.add(' + JSON.stringify(scope.slice(1)) + ')';
    }

    return sandboxDocument(
        // Only until the canvas code of the preview can report its own errors.
        'window.addEventListener("error",event=>window.startCanvas||parent.postMessage({preview:true,error:event.message},"*"));',
        setup,
        'document.head.appendChild(document.createElement("style")).textContent=' +
            JSON.stringify(sandboxStyles(css)),
        { module: js },
    );
}

export async function inspectDeclaration(
    source: Instance,
    rule: StyleSource,
    value: string,
    scope: string,
): Promise<{ before: string; after: string; fingerprint: string }> {
    const result = await request<{
        baseline: ViteResult;
        preview: ViteResult;
        fingerprint: string;
    }>('/vite-rule', {
        id: source.vite,
        path: rule.path,
        entry: projectPath(source),
        app: appInput(source),
        version: rule.version,
        property: rule.property,
        origin: rule.origin,
        value,
    });

    return {
        before: previewDocument(result.baseline, scope),
        after: previewDocument(result.preview, scope),
        fingerprint: result.fingerprint,
    };
}

export async function writeDeclaration(
    source: Instance,
    rule: StyleSource,
    value: string,
    fingerprint: string,
): Promise<void> {
    const result = await request<ViteResult & { writable: boolean }>('/vite-rule-apply', {
        id: source.vite,
        path: rule.path,
        entry: projectPath(source),
        app: appInput(source),
        version: rule.version,
        property: rule.property,
        origin: rule.origin,
        value,
        fingerprint,
    });
    const base = previewFor(source);

    if (base && ! source.structure) {
        activate(makePreview(base.source, result, result.writable));
    }
}

function makePreview(source: Instance, result: ViteResult, writable: boolean): Preview {
    const { colors, palette, measures, entry, version, theme } = result;

    return {
        styleSources: result.styleSources,
        dependencies: result.dependencies,
        watched: result.watched,
        diagnostics: result.diagnostics,
        start: result.start,
        answers: result.answers,
        source: result.exportName ? { ...source, exportName: result.exportName } : source,
        document: previewDocument(result),
        fontStyles: result.css,
        colors,
        palette,
        measures,
        entry,
        version,
        theme,
        images: result.images,
        parts: result.parts,
        writable,
    };
}

export interface OpeningLibrary {
    catalog: Catalog;
    previews: Record<string, ViteResult & { writable: boolean }>;
}

// The server verified this catalog and these base builds in one filesystem pass.
// Activate them before the first canvas render. LiveView applies each instance's edits.
export function openLibrary({ catalog, previews }: OpeningLibrary): void {
    rememberCatalog(catalog);
    localCatalog.value = catalog;

    if (restorePaused.value) {
        return;
    }

    for (const [path, result] of Object.entries(previews)) {
        const file = catalog.entries.find((entry) => entry.path === path);

        if (! file || file.type === 'css') {
            continue;
        }

        const source = projectSource(catalog, path);
        activate(makePreview(source, result, result.writable));
    }
}

export interface Proposal {
    version: string;
    edits: NestedValues;
    structure?: Structure;
    fingerprint?: string;
}

export async function sourceRevisions(
    id: string,
    paths: string[],
    signal: AbortSignal,
): Promise<(string | null)[]> {
    const { revisions } = await request<{ revisions: (string | null)[] }>(
        '/vite-status',
        { id, paths },
        signal,
    );

    return revisions;
}

// Views of one component open the same pages together.
const openings = new Map<string, Promise<Preview>>();

// Build a preview again with the pages that its application opened, and show it.
export function openPages(preview: Preview, paths: string[]): Promise<Preview> {
    const { source, version } = preview;
    rememberPages(source, paths);
    const key = JSON.stringify([source.path, version, openedPages(source)]);

    async function open(): Promise<Preview> {
        const next = await renderVite(source);

        if (next.version !== version) {
            throw new Error('The saved file changed. Refresh previews.');
        }

        activate(next);

        return next;
    }

    if (! openings.has(key)) {
        openings.set(
            key,
            open().finally(() => openings.delete(key)),
        );
    }

    return openings.get(key)!;
}

export async function renderVite(source: Instance): Promise<Preview> {
    const result = await request<ViteResult & { writable: boolean }>('/vite-preview', {
        id: source.vite,
        path: projectPath(source),
        app: appInput(source),
        pages: openedPages(source),
    });

    return makePreview(source, result, result.writable);
}

// Read the structure of a component without a bundle. A component that opens on its page needs
// no document of its own, and a bundle of a large application takes many seconds. The page has
// the same styles.
export async function outlineVite(
    source: Instance,
    page: Preview | undefined,
    outline: 'layers' | 'styles' = 'layers',
): Promise<Preview> {
    const result = await request<ViteResult & { writable: boolean }>('/vite-preview', {
        id: source.vite,
        path: projectPath(source),
        app: appInput(source),
        outline,
    });

    return withStyles(
        { ...makePreview(source, result, result.writable), document: '', outline },
        page,
    );
}

// The outlines that the editor reads before a person opens a component.
const prepared = new Map<string, Promise<Preview | undefined>>();

// Read the components of a page in one request, after the page shows. Then read the components that
// those use, and so on, so that each deeper level opens at once too.
export function prepareOutlines(page: Preview, sources: Instance[]): void {
    const missing = sources.filter((source) => {
        const key = keyFor(source);

        return ! previews.has(key) && ! prepared.has(key);
    });

    if (! missing.length) {
        return;
    }

    const paths = [...new Set(missing.map(projectPath))].slice(0, 40);
    const answer = request<{
        outlines: Record<string, ViteResult>;
        writable: boolean;
    }>('/vite-outlines', { id: page.source.vite, app: appInput(page.source), paths }).catch(
        () => undefined,
    );

    const outlines = missing.map((source) => {
        const key = keyFor(source);
        const outline = answer.then((result) => {
            const data = result?.outlines[projectPath(source)];

            if (! data) {
                prepared.delete(key);

                return;
            }

            return withStyles(
                {
                    ...makePreview(source, data, result.writable),
                    document: '',
                    outline: 'layers',
                },
                page,
            );
        });
        prepared.set(key, outline);

        return outline;
    });
    void Promise.all(outlines).then((found) =>
        prepareOutlines(
            page,
            found.flatMap((outline) =>
                outline?.entry ? definitionsIn(outline.source, outline.entry.sites) : [],
            ),
        ),
    );
}

// Use the outline that is there, or the one that comes first. The file can change after it.
export async function openOutline(
    source: Instance,
    page: Preview | undefined,
    version?: string,
): Promise<Preview> {
    const key = keyFor(source);
    const early = prepared.get(key);

    if (early) {
        const own = early.then((outline) => {
            if (! outline || (version && outline.version !== version)) {
                prepared.delete(key);
                throw new Error('The component changed.');
            }

            return outline;
        });

        const quick = await Promise.race([
            own.catch(() => undefined),
            new Promise<undefined>((resolve) => setTimeout(resolve, 30)),
        ]);

        return quick ?? Promise.any([own, outlineVite(source, page)]);
    }

    return outlineVite(source, page);
}

export function withStyles(preview: Preview, page: Preview | undefined): Preview {
    const { colors, palette, measures, theme, diagnostics, fontStyles } = page ?? {};

    return { ...preview, colors, palette, measures, theme, diagnostics, fontStyles };
}

// Build the previews of one application again, after its styles or its page changed.
export async function refreshApp(catalog: Catalog, app?: App): Promise<void> {
    const own = appsOf(catalog).length ? app?.start : undefined;
    const old = Array.from(previews.values()).filter(
        ({ source }) => source.vite === catalog.id && source.app === own,
    );
    let failure: unknown;
    old.forEach(({ source }) => refreshing.add(keyFor(source)));

    for (const { source } of old) {
        const key = keyFor(source);

        try {
            activate(await renderVite(source));
        } catch (error) {
            failure ??= error;
            restoreFailures.set(key, errorMessage(error).slice(0, 240));
        } finally {
            refreshing.delete(key);
        }
    }

    if (failure) {
        throw failure;
    }
}

// Save the answer that the previews give for a request, and show it in each preview.
export async function saveAnswer(
    { source: { vite: id } }: Preview,
    name: string,
    value: unknown,
): Promise<void> {
    await request('/vite-answer', { id, name, value });
    const couldNotStart = forgetStops(id!);

    for (const preview of previews.values()) {
        if (preview.source.vite === id && (preview.start || couldNotStart)) {
            const next = await renderVite(preview.source);

            if (next.version === preview.version) {
                activate(next);
            }
        }
    }
}

export async function applyColors(
    active: Preview[],
    edits: Record<string, string>,
): Promise<Preview[]> {
    const { source, theme } = active[0];
    const { previews, writable } = await request<{ previews: ViteResult[]; writable: boolean }>(
        '/vite-theme',
        {
            id: source.vite,
            path: theme!.path,
            app: { ...appInput(source), stylesheet: theme!.path },
            version: theme!.version,
            edits,
            entries: active.map((preview) => ({
                path: projectPath(preview.source),
                version: preview.version,
            })),
        },
    );

    return previews.map((result, index) => makePreview(active[index].source, result, writable));
}

// Linked views can reconnect simultaneously after reload. Share the in-flight compile.
const builds = new WeakMap<Preview, Map<string, Promise<Preview>>>();

export function buildVariant(
    base: Preview,
    structure: Structure,
    outline?: 'layers' | 'styles',
): Promise<Preview> {
    const key = JSON.stringify([structure, outline]);
    let pending = builds.get(base);

    if (! pending) {
        builds.set(base, (pending = new Map()));
    }

    const existing = pending.get(key);

    if (existing) {
        return existing;
    }

    const job = compileVariant(base, structure, outline).finally(() => pending.delete(key));
    pending.set(key, job);

    return job;
}

async function compileVariant(
    base: Preview,
    structure: Structure,
    outline?: 'layers' | 'styles',
): Promise<Preview> {
    if (base.version !== structure.version) {
        throw new Error(
            'The original file changed. Reset this template draft or reconnect its original source.',
        );
    }

    const result = await request<ViteResult & { writable: boolean }>('/vite-preview', {
        id: base.source.vite,
        path: projectPath(base.source),
        app: appInput(base.source),
        structure,
        ...(outline ? { outline } : { pages: openedPages(base.source) }),
    });
    const complete = makePreview(base.source, result, result.writable);
    const preview = outline ? withStyles({ ...complete, document: '', outline }, base) : complete;
    rememberVariant(base, structure, preview);

    return preview;
}

// A changed template belongs to its original preview. Build the drafts for a new original first, so
// they show without a gap. The canvas builds each other template when it needs one.
export async function rebuildTemplates(project: string, drafts: Layer[]): Promise<void> {
    const originals = [...previews].filter(([, { source }]) => source.vite === project);
    const next = new Map(originals.map(([key, preview]) => [key, { ...preview }]));
    await Promise.all(
        drafts.map(({ source }) => {
            const base = source && next.get(keyFor(source));

            return base && source.structure && buildVariant(base, source.structure, base.outline);
        }),
    );

    for (const [key, preview] of originals) {
        // The file can change in the meantime.
        if (previews.get(key) === preview) {
            previews.set(key, next.get(key)!);
        }
    }
}

// Learn what the classes of an open component do. Only Tailwind needs the styles for that.
export async function styleOutline(outline: Preview, drafts: Layer[]): Promise<void> {
    const { source } = outline;
    const base = previews.get(keyFor(source));

    if (base === outline) {
        completeOutline(outline, await outlineVite(source, outline, 'styles'));

        return;
    }

    const draft = drafts.find((layer) => layer.source && previewFor(layer.source) === outline);

    if (base && draft?.source?.structure) {
        await buildVariant(base, draft.source.structure, 'styles');
    }
}

// Replace an outline by a preview with a document, for a component that shows on its own.
export async function completeVite(outline: Preview, structure?: Structure): Promise<void> {
    const base = previews.get(keyFor(outline.source));

    if (base === outline) {
        completeOutline(outline, await renderVite(outline.source));
    } else if (base && structure) {
        await buildVariant(base, structure);
    }
}

export interface CreationPlan {
    fingerprint: string;
    writable: boolean;
    images: string[];
    entry: Entry;
    path: string;
    code: string;
    preview: Preview;
}

// Review a new component file, or write it with the fingerprint of that review.
export async function planCreation(
    catalog: Catalog,
    design: Creation,
    fingerprint?: string,
): Promise<CreationPlan> {
    const source = projectSource(catalog, catalog.name + '/' + design.component);
    const result = await request<{
        files: { entry: Entry; path: string; code: string; preview: ViteResult }[];
        fingerprint: string;
        writable: boolean;
        images: string[];
    }>(fingerprint ? '/vite-create' : '/vite-plan', {
        id: catalog.id,
        design,
        fingerprint,
        app: appInput(source),
    });
    const [{ preview, ...file }] = result.files;

    return {
        ...file,
        fingerprint: result.fingerprint,
        writable: result.writable,
        images: result.images,
        preview: makePreview(source, preview, result.writable),
    };
}

export function recoverFiles(
    project: Catalog,
    operation: 'finish' | 'release',
): Promise<{ finished: boolean }> {
    return request<{ finished: boolean }>('/vite-recover', {
        id: project.id,
        fingerprint: project.pending?.fingerprint,
        operation,
    });
}

export interface ChangeInput {
    base: Preview;
    expected: string;
    proposal: Proposal;
}

export interface CombinedDrafts {
    patch: string;
    writable: boolean;
    fingerprint: string;
    // Changed files without a preview, for example a language file or a stylesheet.
    others: { path: string; patch: string }[];
    // The project paths of the new images.
    images: string[];
    files: {
        preview: Preview;
        path: string;
        patch: string;
        created: boolean;
        related: string[];
        doc: string;
    }[];
}

// Show the changed components at once, in a page that is on the canvas. The complete build of the
// review follows, and only that result can go to the code.
export async function sketchDrafts(
    drafts: ChangeInput[],
    signal: AbortSignal,
): Promise<CombinedDrafts | undefined> {
    const paths = drafts.map(({ base }) => projectPath(base.source));
    const [{ source }] = drafts.map(({ base }) => base);
    const page = Array.from(previews.values()).find(
        (preview) =>
            preview.source.vite === source.vite &&
            preview.source.app === source.app &&
            preview.document &&
            paths.every((path) => preview.parts?.includes(path)),
    );

    if (! page) {
        return;
    }

    // Each file shows the changes of the other files too.
    const layers = drafts.length > 1 ? drafts : [];
    const inputs = [...drafts, ...layers].map(({ base, proposal }, index) => ({
        path: projectPath(base.source),
        ...proposal,
        main: index < drafts.length,
    }));
    const parts = inputs.length > 6 ? undefined : await compileParts(page, inputs, signal);

    if (! parts) {
        return;
    }

    return {
        patch: '',
        writable: false,
        fingerprint: '',
        images: [],
        others: [],
        files: drafts.map(({ base, expected }, index) => {
            const { path, code, patch, entry } = parts[index];

            if (entry?.source !== expected) {
                throw new Error('The preview differs from the draft. Refresh and retry.');
            }

            const others = parts.slice(drafts.length).filter((part) => part.path !== path);
            const doc = documentWith(page.document, [{ path, code }, ...others], path);

            return {
                preview: { ...base, document: doc },
                path,
                patch,
                created: false,
                related: [],
                doc,
            };
        }),
    };
}

export async function combineDrafts(
    drafts: ChangeInput[],
    fingerprint?: string,
    theme?: { path: string; version: string; edits: Record<string, string>; fonts?: string[] },
    signal?: AbortSignal,
): Promise<CombinedDrafts> {
    const id = drafts[0]?.base.source.vite;

    if (! id || drafts.some((change) => change.base.source.vite !== id)) {
        throw new Error('Choose files in the same project.');
    }

    const files = drafts.map(({ base, proposal }) => ({
        path: projectPath(base.source),
        app: appInput(base.source),
        ...proposal,
    }));
    const result = await request<{
        files: {
            path: string;
            related: string[];
            patch: string;
            preview: ViteResult;
            created: boolean;
        }[];
        patch: string;
        writable: boolean;
        fingerprint: string;
        texts: { path: string; patch: string }[];
        images: string[];
        stylesheet?: { path: string; patch: string };
    }>(fingerprint ? '/vite-batch' : '/vite-changes', { id, files, fingerprint, theme }, signal);

    if (theme && result.stylesheet?.path !== theme.path) {
        throw new Error('Missing reviewed stylesheet.');
    }

    if (result.files.length < drafts.length) {
        throw new Error('Missing reviewed file.');
    }

    const additions = new Map(
        drafts.flatMap(({ base, proposal }) =>
            createdComponents(proposal.structure).map(({ path }) => [path, base.source] as const),
        ),
    );

    return {
        patch: result.patch,
        writable: result.writable,
        fingerprint: result.fingerprint,
        images: result.images,
        others: [...result.texts, ...(result.stylesheet ? [result.stylesheet] : [])],
        files: result.files.map((file, index) => {
            let preview: Preview;

            if (index < drafts.length) {
                const { base, expected } = drafts[index];

                if (
                    file.created ||
                    file.path !== files[index].path ||
                    file.preview.entry?.source !== expected
                ) {
                    throw new Error(
                        'The combined preview differs from the draft. Refresh and retry.',
                    );
                }

                preview = makePreview(base.source, file.preview, result.writable);
            } else {
                const owner = additions.get(file.path);

                if (! file.created || ! owner) {
                    throw new Error('Unexpected component in the review.');
                }

                additions.delete(file.path);
                preview = makePreview(
                    {
                        vite: id,
                        stylesheet: owner.stylesheet,
                        ...(owner.app && { app: owner.app }),
                        path: owner.path.split('/')[0] + '/' + file.path,
                        values: {},
                    },
                    file.preview,
                    result.writable,
                );
            }

            return {
                preview,
                path: file.path,
                patch: file.patch,
                created: file.created,
                related: file.related,
                doc: preview.document,
            };
        }),
    };
}

export function restoreChanges(
    catalog: Catalog,
    operation: 'restore' | 'release',
): Promise<{ restored: boolean }> {
    return request<{ restored: boolean }>('/vite-restore', {
        id: catalog.id,
        record: catalog.interrupted?.id,
        operation,
    });
}

// The last build with edits in shared components, for each preview. Views of one page
// at several widths need the same build, and so does a canvas that opens again.
const sharedBuilds = new WeakMap<Preview, { key: string; document: Promise<string> }>();

interface PartInput {
    path: string;
    version?: string;
    edits: NestedValues;
    structure?: Structure;
    main?: boolean;
}

interface CompiledPart {
    path: string;
    code: string;
    entry: Preview['entry'];
    version: string;
    patch: string;
}

// Compile only the changed components. The page that is on the canvas has all other code.
async function compileParts(
    base: Preview,
    parts: PartInput[],
    signal?: AbortSignal,
): Promise<CompiledPart[] | undefined> {
    if (! parts.every(({ path }) => base.parts?.includes(path))) {
        return;
    }

    const result = await request<{ parts?: CompiledPart[] }>(
        '/vite-parts',
        { id: base.source.vite, app: appInput(base.source), parts },
        signal,
    );

    return result.parts;
}

async function buildShared(
    base: Preview,
    input: { structure?: Structure; shared: PartInput[] },
): Promise<string> {
    // The changes of the page itself need a complete build.
    const parts = input.structure ? undefined : await compileParts(base, input.shared);

    if (parts) {
        return documentWith(base.document, parts);
    }

    const result = await request<ViteResult>('/vite-preview', input);

    if (result.version !== base.version) {
        throw new Error('The saved page changed. Refresh previews before editing.');
    }

    return previewDocument(result);
}

export function sharedDocument(
    base: Preview,
    source: Instance,
    definitions: Layer[],
): Promise<string> {
    const input = {
        id: source.vite,
        path: projectPath(source),
        app: appInput(source),
        structure: source.structure,
        shared: definitions.map((layer) => ({
            path: projectPath(layer.source!),
            version: layer.definitionVersion,
            edits: layer.source!.nested ?? {},
            structure: layer.source!.structure,
        })),
        pages: openedPages(source),
    };
    const key = JSON.stringify(input);
    const last = sharedBuilds.get(base);

    if (last?.key === key) {
        return last.document;
    }

    const document = buildShared(base, input);
    sharedBuilds.set(base, { key, document });
    // A failed build must not stop the next try.
    document.catch(() => sharedBuilds.delete(base));

    return document;
}
