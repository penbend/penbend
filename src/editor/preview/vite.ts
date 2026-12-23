import { shallowRef } from 'vue';

import { type PreviewEdits, previewEdits } from '../../core/utilities';
import { type NestedValues, patchEntry } from '../../frameworks/shared/nested';
import { createdComponents, type Structure } from '../../frameworks/shared/structure';
import { sandboxDocument, sandboxStyles } from './document';
import {
    activate,
    keyFor,
    type Preview,
    previewFor,
    previews,
    rememberVariant,
    restorePaused,
} from './session';

import type { ComponentInputs, Creation } from '../../core/creation.ts';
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
            request<Catalog>(url).finally(() => loading.delete(key)),
        );
    }

    return loading.get(key)!;
}

type ViteResult = Pick<
    Preview,
    | 'styleSources'
    | 'entry'
    | 'colors'
    | 'version'
    | 'theme'
    | 'dependencies'
    | 'watched'
    | 'diagnostics'
    | 'start'
    | 'answers'
    | 'images'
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
        version: rule.version,
        property: rule.property,
        origin: rule.origin,
        value,
        fingerprint,
    });
    const base = previewFor(source);

    if (base && ! source.structure) {
        activate(makePreview(base.source, base.isPage, result, result.writable));
    }
}

function makePreview(
    source: Instance,
    isPage: boolean,
    result: ViteResult,
    writable: boolean,
): Preview {
    const { colors, entry, version, theme } = result;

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
        isPage,
        colors,
        entry,
        version,
        theme,
        images: result.images,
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
    localCatalog.value = catalog;

    if (restorePaused.value) {
        return;
    }

    for (const [path, result] of Object.entries(previews)) {
        const file = catalog.entries.find((entry) => entry.path === path);

        if (! file || file.type === 'css') {
            continue;
        }

        const source = { path, vite: catalog.id, stylesheet: catalog.css, values: {} };
        activate(makePreview(source, file.type === 'page', result, result.writable));
    }
}

export interface PageComparison {
    lines: number[] | undefined;
    overrides: PreviewEdits | undefined;
    relation: 'direct' | 'indirect' | 'dynamic' | 'none';
    measurable: boolean | undefined;
    before: string | undefined;
    after: string | undefined;
}

export async function comparePage(
    source: Instance,
    version: string,
    reviewed: string | undefined,
    page: Entry,
    context?: Instance,
): Promise<PageComparison> {
    const active = context && previewFor(context);

    if (context && ! active?.version) {
        throw new Error('Reconnect the page draft before comparing.');
    }

    const result = await request<{
        relation: 'direct' | 'indirect' | 'dynamic' | 'none';
        measurable?: boolean;
        before?: ViteResult;
        after?: ViteResult;
    }>('/vite-impact', {
        consumerStructure: context?.structure && {
            ...context.structure,
            reviewed: active?.version,
        },
        id: source.vite,
        path: projectPath(source),
        consumer: page.path.split('/').slice(1).join('/'),
        version,
        edits: source.nested ?? {},
        structure: source.structure && { ...source.structure, reviewed },
    });

    if (
        active &&
        result.before &&
        [result.before, result.after].some((output) => output && output.version !== active.version)
    ) {
        throw new Error('The saved page changed. Refresh previews and review the page draft.');
    }

    if (context?.nested && active?.entry) {
        patchEntry(active.entry, context.nested);
    }

    const overrides = active
        ? previewEdits(active.entry, JSON.parse(JSON.stringify(context?.nested ?? {})))
        : undefined;
    const lines = result.before?.entry?.sites
        .filter((site) => site.componentPath === projectPath(source))
        .map((site) => site.line);

    function currentDocument(data?: ViteResult): string | undefined {
        return data && makePreview(source, true, data, false).document;
    }

    return {
        lines,
        overrides,
        relation: result.relation,
        measurable: result.measurable,
        before: currentDocument(result.before),
        after: currentDocument(result.after),
    };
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

// A build leaves out the pages that an application loads later. Remember the pages that the
// previews of each project opened, so the next builds have them.
const projectPages = new Map<string, Set<string>>();

function openedPages(source: Instance): string[] {
    return Array.from(projectPages.get(source.vite!) ?? []);
}

// Views of one component open the same pages together.
const openings = new Map<string, Promise<Preview>>();

// Build a preview again with the pages that its application opened, and show it.
export function openPages(preview: Preview, paths: string[]): Promise<Preview> {
    const { source, isPage, version } = preview;
    projectPages.set(source.vite!, new Set([...openedPages(source), ...paths]));
    const key = JSON.stringify([source.path, version, openedPages(source)]);

    async function open(): Promise<Preview> {
        const next = await renderVite(source, isPage);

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

export async function renderVite(source: Instance, isPage: boolean): Promise<Preview> {
    const result = await request<ViteResult & { writable: boolean }>('/vite-preview', {
        id: source.vite,
        path: projectPath(source),
        pages: openedPages(source),
    });

    return makePreview(source, isPage, result, result.writable);
}

// Save the answer that the previews give for a request, and show it in each preview.
export async function saveAnswer(
    { source: { vite: id } }: Preview,
    name: string,
    value: unknown,
): Promise<void> {
    await request('/vite-answer', { id, name, value });

    for (const preview of previews.values()) {
        if (preview.source.vite === id && preview.start) {
            const next = await renderVite(preview.source, preview.isPage);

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
            version: theme!.version,
            edits,
            entries: active.map((preview) => ({
                path: projectPath(preview.source),
                version: preview.version,
            })),
        },
    );

    return previews.map((result, index) =>
        makePreview(active[index].source, active[index].isPage, result, writable),
    );
}

// Linked views can reconnect simultaneously after reload. Share the in-flight compile.
const builds = new WeakMap<Preview, Map<string, Promise<Preview>>>();

export function buildVariant(base: Preview, structure: Structure): Promise<Preview> {
    const key = JSON.stringify(structure);
    let pending = builds.get(base);

    if (! pending) {
        builds.set(base, (pending = new Map()));
    }

    const existing = pending.get(key);

    if (existing) {
        return existing;
    }

    const job = compileVariant(base, structure).finally(() => pending.delete(key));
    pending.set(key, job);

    return job;
}

async function compileVariant(base: Preview, structure: Structure): Promise<Preview> {
    if (base.version !== structure.version) {
        throw new Error(
            'The original file changed. Reset this template draft or reconnect its original source.',
        );
    }

    const result = await request<ViteResult & { writable: boolean }>('/vite-preview', {
        id: base.source.vite,
        path: projectPath(base.source),
        structure,
        pages: openedPages(base.source),
    });
    const preview = makePreview(base.source, base.isPage, result, result.writable);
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

            return base && source.structure && buildVariant(base, source.structure);
        }),
    );

    for (const [key, preview] of originals) {
        // The file can change in the meantime.
        if (previews.get(key) === preview) {
            previews.set(key, next.get(key)!);
        }
    }
}

export interface CreationPlan {
    baseline: string | undefined;
    fingerprint: string;
    patch: string;
    writable: boolean;
    images: string[];
    files: {
        entry: Entry;
        path: string;
        code: string;
        patch: string | undefined;
        preview: Preview;
    }[];
}

export async function planCreation(
    catalog: Catalog,
    design: Creation,
    fingerprint?: string,
): Promise<CreationPlan> {
    const result = await request<{
        baseline?: Pick<ViteResult, 'js' | 'css'>;
        files: {
            entry: Entry;
            path: string;
            code: string;
            patch?: string;
            isPage: boolean;
            preview: ViteResult;
        }[];
        fingerprint: string;
        writable: boolean;
        patch: string;
        images: string[];
    }>(fingerprint ? '/vite-create' : '/vite-plan', { id: catalog.id, design, fingerprint });

    return {
        baseline: result.baseline && previewDocument(result.baseline),
        fingerprint: result.fingerprint,
        patch: result.patch,
        writable: result.writable,
        images: result.images,
        files: result.files.map((file) => {
            const source = {
                path: catalog.name + '/' + file.path,
                vite: catalog.id,
                stylesheet: catalog.css,
                values: {},
            };

            return {
                entry: file.entry,
                path: file.path,
                code: file.code,
                patch: file.patch,
                preview: makePreview(source, file.isPage, file.preview, result.writable),
            };
        }),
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

                preview = makePreview(base.source, base.isPage, file.preview, result.writable);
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
                        path: owner.path.split('/')[0] + '/' + file.path,
                        values: {},
                    },
                    false,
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

export function loadInputs(catalog: Catalog, path: string): Promise<ComponentInputs> {
    return request<ComponentInputs>('/vite-inputs', {
        id: catalog.id,
        path,
    });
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

export interface InsertionTargets {
    version: string;
    layers: { id: string; name: string; line: number; inside: boolean; sibling: boolean }[];
}

export function loadTargets(catalog: Catalog, path: string): Promise<InsertionTargets> {
    return request<{
        version: string;
        layers: { id: string; name: string; line: number; inside: boolean; sibling: boolean }[];
    }>('/vite-targets', { id: catalog.id, path });
}

// The last build with edits in shared components, for each preview. Views of one page
// at several widths need the same build, and so does a canvas that opens again.
const sharedBuilds = new WeakMap<Preview, { key: string; document: Promise<string> }>();

async function buildShared(base: Preview, input: object): Promise<string> {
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
