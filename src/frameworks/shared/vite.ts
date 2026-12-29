import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import postcss from 'postcss';

import { accepts, type PropSchema } from '../../core/propShape.ts';
import { type DesignToken, normalizedToken, type Theme } from '../../core/theme.ts';
import { classEdits, splitEdits } from '../../core/utilities.ts';
import { capabilities, isReact, sandboxBoot } from '../adapter.ts';
import { planReactImports } from '../react/imports.ts';
import {
    inspectReact,
    neededProps,
    reactComponents,
    selectable,
    usageFields,
} from '../react/inspect.ts';
import { instrumentReact, markReactPropText } from '../react/instrument.ts';
import { reactPreview } from '../react/preview.ts';
import { planImports } from '../vue/componentImports.ts';
import { vueImports } from '../vue/componentSources.ts';
import { importName, instrumentEntry } from '../vue/instrument.ts';
import { fitsPage, partCode, registeredParts, registerParts } from '../vue/parts.ts';
import { vuePreview } from '../vue/preview.ts';
import { declaredProps } from '../vue/props.ts';
import { appImages } from './appImages.ts';
import { type CompiledClasses, readClasses } from './compiledClasses.ts';
import { componentGraph } from './componentGraph.ts';
import { loadConfig } from './config.ts';
import { frameFiles } from './creation.ts';
import { editableFiles, exactly } from './filters.ts';
import { leaveOutFinish } from './finish.ts';
import { guardMissing } from './guards.ts';
import { declaredTokens, importedCss, keepTokens } from './importedCss.ts';
import { componentIn, type EntrySource, type NestedValues, patchEntry, targets } from './nested.ts';
import { previewBundle } from './previewBundle.ts';
import { previewGraph } from './previewGraph.ts';
import { previewStyles } from './previewStyles.ts';
import {
    componentFile,
    fileAt,
    hash,
    indexable,
    linkedSource,
    type Project,
    replaceFile,
    sourceLocation,
    sourcePath,
    textFile,
} from './project.ts';
import { imageAddresses, publicFolder } from './projectImages.ts';
import { readPropSchema } from './propSchema.ts';
import { iconSheets, publicImages } from './publicAssets.ts';
import { canPreview, holdsText, inProject } from './scan.ts';
import {
    answersPath,
    captureStart,
    leaveOutPages,
    pageName,
    readAnswers,
    showInApp,
    shownIn,
    type Start,
    startCode,
    startFile,
} from './start.ts';
import { storedModules } from './storedModules.ts';
import { createdComponents, insertedImages } from './structure.ts';
import { patchDeclaration } from './styleSources.ts';
import { classTable, compiledFamilies, utilityFamilies, verifyUtilities } from './tailwind.ts';
import { compileSheet } from './tailwindThread.ts';
import { scriptsBeside, textFiles } from './textFiles.ts';
import { findPlaces, type Instrumented } from './textPlaces.ts';
import { applyEdits, type FileEdit } from './texts.ts';
import { patchTheme } from './theme.ts';
import { restructure } from './transform.ts';

import type { Diagnostics } from '../../core/preview.ts';
import type { StyleSource } from '../../core/styleSource.ts';
import type { Proposal as SharedProposal } from '../../server/changeSet.ts';
import type { Structure } from './structure.ts';

export { fileAt, indexProject, previewFile, type Project, viteProject } from './project.ts';

export { hash };

export class SourceConflict extends Error {
    disk?: string;
    constructor(message: string, disk?: string) {
        super(message);

        if (disk !== undefined && Buffer.byteLength(disk) <= 2_000_000) {
            this.disk = disk;
        }
    }
}

export interface CompiledPreview {
    styleSources?: StyleSource[];
    theme?: Theme;
    exportName?: string;
    inputs: Inputs;
    watched?: Inputs;
    dependencies: string[];
    diagnostics: Diagnostics;
    js: string;
    css: string;
    colors: Record<string, string>;
    // The colors that Tailwind adds to those of the project.
    palette: Record<string, string>;
    // The other tokens of the project, such as a radius or a distance.
    measures: Record<string, DesignToken>;
    entry?: EntrySource;
    // The file that starts the application around this component.
    start?: string;
    // The sample answers of the project, by the name of their request.
    answers?: Record<string, unknown>;
    version?: string;
    // Edits in the other files that hold a text of this component.
    files?: FileEdit[];
    // The project paths of the images that the project does not have yet.
    images?: string[];
    // The components of the bundle that another version can replace.
    parts?: string[];
    // The code of one component, for a page that has its other modules.
    part?: string;
}

interface Proposal {
    before: string;
    edits: NestedValues;
    structure?: Structure;
    // Stop when the proposed source is known, and leave the bundle empty.
    sourceOnly?: boolean;
}

function proposedEntry(
    entry: EntrySource,
    { before, edits, structure }: Proposal,
    hasUtilities: boolean,
    requested: Map<string, string>,
    resolved?: ReadonlyMap<string, string>,
): Instrumented & { files: FileEdit[] } {
    const original = targets(entry);

    for (const [id, values] of Object.entries(edits)) {
        const site = original.find((site) => site.id === id);

        if (! site || ! values || typeof values !== 'object' || Array.isArray(values)) {
            throw new Error('Invalid component props.');
        }

        if (site.element) {
            const { utilities } = splitEdits(values);

            for (const { from, to, property } of classEdits(entry, site, utilities)) {
                for (const name of [from, to].filter(Boolean)) {
                    requested.set(name, property);
                }
            }

            continue; // patchEntry checks each style and its value.
        }

        for (const [key, value] of Object.entries(values)) {
            if (key.startsWith('$')) {
                continue; // patchEntry checks each text and its place.
            }

            if (
                (site.schema?.[key]
                    ? ! accepts(site.schema[key], value)
                    : ! Object.hasOwn(site.props ?? {}, key) ||
                      site.props?.[key] !== typeof value) ||
                (typeof value === 'number' && ! Number.isFinite(value)) ||
                (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
                site.attrs.filter((attribute) => attribute.key === key).length > 1
            ) {
                throw new Error('Unsupported prop or value for ' + site.name + '.' + key);
            }
        }
    }

    const patched = patchEntry(entry, edits);

    if (! patched.changes.length && (! structure || patched.code === before)) {
        throw new Error('No source changes selected.');
    }

    const next = (entry.framework === 'react' ? instrumentReact : instrumentEntry)(
        patched.code,
        hasUtilities,
        undefined,
        resolved,
    );
    const updated = targets(next.entry);

    if (
        updated.length !== original.length ||
        updated.some(
            (site, index) =>
                site.name !== original[index].name || !! site.element !== !! original[index].element,
        )
    ) {
        throw new Error('Cannot safely match components after editing.');
    }

    for (const [index, site] of updated.entries()) {
        site.props = original[index].props;
        site.schema = original[index].schema;
        site.componentPath = original[index].componentPath;
        site.emptySlots = original[index].emptySlots;
    }

    return { ...next, files: patched.files };
}

// Outside the proposed files, pin local Vue, JS, TS and CSS modules, configured CSS
// entry, project setup and Vite config during a grouped review. These hashes
// also detect edits that compile to identical JS and CSS.
type Inputs = [string, string][];

export async function sourceDigest(project: Project, path: string): Promise<string> {
    try {
        const location = sourceLocation(project, path);
        const file = join(location.root, location.path);

        if (
            file === project.config ||
            path === project.setup ||
            path === 'package.json' ||
            (holdsText(path) && ! indexable(path) && ! /[\\?#\0]/.test(path))
        ) {
            if ((await realpath(file)) !== file || ! (await lstat(file)).isFile()) {
                throw new Error();
            }
        } else {
            await componentFile(project, path);
        }

        return createHash('sha256')
            .update(await readFile(file))
            .digest('hex');
    } catch {
        throw new SourceConflict(path + ' is no longer available. Review again.');
    }
}

export async function checkInputs(
    project: Project,
    files: { preview: { inputs: Inputs } }[],
): Promise<void> {
    const expected = new Map<string, string>();

    for (const file of files) {
        for (const [path, digest] of file.preview.inputs) {
            if (expected.has(path) && expected.get(path) !== digest) {
                throw new SourceConflict(path + ' changed between previews. Review again.');
            }

            expected.set(path, digest);
        }
    }

    for (const [path, digest] of expected) {
        if ((await sourceDigest(project, path)) !== digest) {
            throw new SourceConflict(path + ' changed since review. Refresh and retry.');
        }
    }
}

interface PatchedFile {
    before: string;
    code: string;
}

// Drafts of several components can change one language file. Write each text once.
export async function patchTexts(
    project: Project,
    previews: CompiledPreview[],
): Promise<Map<string, PatchedFile>> {
    const files = new Map<string, FileEdit[]>();
    const patched = new Map<string, PatchedFile>();

    for (const { path, ...edit } of previews.flatMap((preview) => preview.files ?? [])) {
        const edits = files.get(path!) ?? [];
        const previous = edits.find((item) => item.start === edit.start);

        if (previous && previous.text !== edit.text) {
            throw new Error(
                'Two drafts change the same text or class in ' + path + '. Choose one.',
            );
        }

        files.set(path!, previous ? edits : [...edits, edit]);
    }

    for (const [path, edits] of files) {
        const before = await readFile(await textFile(project.root, path), 'utf8');

        if (previews.some(({ entry }) => (entry?.files?.[path] ?? before) !== before)) {
            throw new SourceConflict(path + ' changed during review. Refresh and review again.');
        }

        patched.set(path, { before, code: applyEdits(before, edits) });
    }

    return patched;
}

// Assemble the live page using only validated edits against matching saved versions.
// Read the layers of many components at once, so that each of them opens without a wait.
export async function outlineComponents(
    project: Project,
    paths: string[],
): Promise<Record<string, CompiledPreview>> {
    if (! Array.isArray(paths) || paths.length > 40) {
        throw new Error('Choose up to forty components.');
    }

    const outlines = await Promise.all(
        paths.map(async (path) => {
            try {
                return [
                    path,
                    await buildPreview(project, path, undefined, undefined, undefined, 'layers'),
                ];
            } catch {
                // Opening this component reports the problem.
                return [];
            }
        }),
    );

    return Object.fromEntries(outlines.filter((outline) => outline.length));
}

export async function renderShared(
    project: Project,
    path: string,
    structure?: Structure,
    shared: SharedProposal[] = [],
    pages: string[] = [],
    outline?: 'layers' | 'styles',
): Promise<CompiledPreview> {
    if (! Array.isArray(shared) || shared.length > 6) {
        throw new Error('Choose up to six shared component drafts.');
    }

    if (! Array.isArray(pages)) {
        throw new Error('Invalid page list.');
    }

    const sources = new Map<string, string>();
    const results: CompiledPreview[] = [];

    for (const input of shared) {
        if (input.path === path || createdComponents(input.structure).length) {
            throw new Error('Invalid shared component.');
        }

        const result = await reviewPreview(
            project,
            input.path,
            input.version,
            input.edits,
            input.structure,
            undefined,
            true,
        );
        sources.set(await componentFile(project, input.path), result.entry!.source);
        results.push(result);
    }

    for (const [name, { code }] of await patchTexts(project, results)) {
        sources.set(join(project.root, name), code);
    }

    return buildPreview(
        project,
        path,
        structure ? { draft: structure } : undefined,
        sources.size ? sources : undefined,
        pages,
        outline,
    );
}

export interface PartProposal extends SharedProposal {
    // The preview shows only this component.
    main?: boolean;
}

export interface CompiledPart {
    path: string;
    code: string;
    entry: EntrySource;
    version: string;
    // The sources, for the patch of a review.
    before: string;
}

// Compile only the changed components, for a page that has all other modules. Without a result, the
// page needs a complete build.
export async function renderParts(
    project: Project,
    proposals: PartProposal[],
): Promise<CompiledPart[] | undefined> {
    if (! Array.isArray(proposals) || ! proposals.length || proposals.length > 6) {
        throw new Error('Choose up to six component drafts.');
    }

    // A setup file can prepare other data for each main component.
    if (project.setup && proposals.some(({ main }) => main)) {
        return;
    }

    try {
        const parts = await Promise.all(
            proposals.map((proposal) => compilePart(project, proposal)),
        );

        return parts.every((part) => part !== undefined) ? parts : undefined;
    } catch (error) {
        // The complete build reports a real mistake. A new class, for example, needs new styles.
        if (error instanceof SourceConflict) {
            throw error;
        }
    }
}

async function compilePart(
    project: Project,
    { path, version, edits = {}, structure, main }: PartProposal,
): Promise<CompiledPart | undefined> {
    if (isReact(path) || createdComponents(structure).length) {
        return;
    }

    const file = await componentFile(project, path);
    const before = await readFile(file, 'utf8');

    if (hash(before) !== version) {
        throw new SourceConflict('Source changed on disk. Refresh before reviewing.', before);
    }

    const changed = !! structure || Object.keys(edits).length > 0;
    const proposal = changed ? { before, edits, structure } : undefined;

    if (main) {
        const { entry, files, images, part } = await buildPreview(
            project,
            path,
            proposal,
            undefined,
            undefined,
            undefined,
            'main',
        );

        return part && ! files && ! images && fitsPage(before, entry!.source)
            ? { path, code: part, entry: entry!, version: hash(entry!.source), before }
            : undefined;
    }

    const outline = await buildPreview(project, path, proposal, undefined, undefined, 'layers');
    const { source } = outline.entry!;

    if (outline.files || outline.images || ! fitsPage(before, source)) {
        return;
    }

    const { part } = await buildPreview(
        project,
        path,
        undefined,
        new Map([[file, source]]),
        undefined,
        undefined,
        'layer',
    );

    return part
        ? { path, code: part, entry: outline.entry!, version: hash(source), before }
        : undefined;
}

type PreviewRequest = [
    path: string,
    proposal?: Proposal | { stylesheet: string } | { draft: Structure },
    virtual?: Map<string, string>,
    // Only a canvas names the pages of the application. Other builds have all of them.
    pages?: string[],
    // Stop when the structure of the component is known, and leave the bundle empty. The effect of
    // its classes needs the styles too.
    outline?: 'layers' | 'styles',
    // Compile only this component, as the main component of a preview or as a layer of a page.
    part?: 'main' | 'layer',
];

export async function buildPreview(
    project: Project,
    ...request: PreviewRequest
): Promise<CompiledPreview> {
    const [, proposal, , , outline, part] = request;
    const known =
        outline ||
        part ||
        project.setup ||
        (proposal && 'sourceOnly' in proposal && proposal.sourceOnly);
    const start = known ? undefined : await startFile(project);

    try {
        // A compiler can fail because it reads the files of the application in another order. It
        // keeps the types that it found, so the next build passes.
        return await compilePreview(project, start, ...request).catch((error) => {
            if (! start || error instanceof SourceConflict) {
                throw error;
            }

            return compilePreview(project, start, ...request);
        });
    } catch (error) {
        if (! start || error instanceof SourceConflict) {
            throw error;
        }

        // The start file can import something that a preview cannot have.
        const problem = String((error as Error).message).slice(0, 250);

        return compilePreview(project, { ...start, problem }, ...request);
    }
}

async function compilePreview(
    project: Project,
    start: Start | undefined,
    ...[path, proposal, virtual, pages, outline, part]: PreviewRequest
): Promise<CompiledPreview> {
    const { root, config } = project;
    // The styles of a large project take most of the time, and the structure does not need them.
    const css = outline === 'layers' || part ? undefined : project.css;
    const features = capabilities(path);

    if (! features) {
        throw new Error('Invalid component file.');
    }

    const adapters = { vue: vuePreview, react: reactPreview };
    const adapter = adapters[features.framework];
    const react = features.framework === 'react';

    if (proposal && 'draft' in proposal && createdComponents(proposal.draft).length) {
        virtual = new Map([
            ...(virtual ?? []),
            ...(await frameFiles(project, proposal.draft, path)),
        ]);
    }

    function locate(path: string): string | Promise<string> {
        const location = sourceLocation(project, path);
        const file = join(location.root, location.path);

        return virtual?.has(file) && indexable(path) ? file : componentFile(project, path);
    }

    function sourceOf(file: string): string | Promise<string> {
        project.used?.add(relative(root, file));

        return virtual?.get(file) ?? readFile(file, 'utf8');
    }

    const component = await locate(path);
    const style = css ? await fileAt(root, css) : undefined;
    const stylesheet = proposal && 'stylesheet' in proposal ? proposal.stylesheet : undefined;
    const styleText = style ? (stylesheet ?? (await readFile(style, 'utf8'))) : undefined;
    const inputs = new Map<string, string>();

    const watched = new Map<string, string>();

    const configName = basename(config);
    watched.set(configName, await sourceDigest(project, configName));

    if (project.setup) {
        watched.set(project.setup, await sourceDigest(project, project.setup));
    }

    if (css && styleText !== undefined) {
        watched.set(css, hash(styleText));
    }

    if (virtual) {
        inputs.set(configName, watched.get(configName)!);

        if (project.setup) {
            inputs.set(project.setup, watched.get(project.setup)!);
        }

        if (css && styleText !== undefined && stylesheet === undefined) {
            inputs.set(css, hash(styleText));
        }
    }

    const { build } = await import('vite');
    const loaded = await loadConfig(project, adapter.mode);
    const publicPath = await publicFolder(root, loaded.config.publicDir);

    const tailwind =
        styleText &&
        /@import\s+["']tailwindcss["']/.test(styleText) &&
        loaded.config.plugins
            ?.flat(3)
            .some(
                (plugin) =>
                    plugin &&
                    'name' in plugin &&
                    plugin.name.startsWith('@tailwindcss/vite:generate'),
            );
    const componentSource = tailwind ? await sourceOf(component) : '';
    const classSource =
        componentSource + (await scriptsBeside(component, componentSource, sourceOf));
    const allStyles = style ? await importedCss(style, styleText!) : '';
    const tokens = declaredTokens(allStyles);
    const families = tailwind ? utilityFamilies(allStyles, classSource) : [];
    const tailwindText = styleText + keepTokens(tokens);
    let compiled: CompiledClasses | undefined;
    let choices: ReturnType<typeof compiledFamilies> = [];
    const requested = new Map<string, string>();
    // Scan unpublished files too. Otherwise the first published component can
    // change the generated CSS while a project is recovering its second file.
    const candidates = families.flatMap((family) => family.choices);

    if (tailwind && virtual) {
        const { Scanner } = await import('@tailwindcss/oxide');
        const scanner = new Scanner({ sources: [] });
        const sources = Array.from(virtual, ([path, content]) => ({
            content,
            extension: path.split('.').at(-1)!,
        }));
        candidates.push(
            ...scanner.scanFiles(sources).filter((name) => /^[^\s"'\\{}]{1,120}$/.test(name)),
        );
    }

    const buildStyle = tailwind
        ? tailwindText + '\n@source inline("' + candidates.join(' ') + '");\n'
        : stylesheet;
    let ready: string | undefined;
    const entry = join(root, '__canvas_preview__.js');
    const reactSource = react ? await sourceOf(component) : '';
    const components = react ? reactComponents(reactSource) : [];
    const boot = sandboxBoot(
        await readFile(new URL('./boot.js', import.meta.url), 'utf8'),
        await readFile(
            new URL(react ? '../react/boot.js' : '../vue/boot.js', import.meta.url),
            'utf8',
        ),
    );
    const [browser, frameImages, missing] = await Promise.all(
        ['browser', 'frameImages', 'missing'].map((name) =>
            readFile(new URL('./' + name + '.js', import.meta.url), 'utf8'),
        ),
    );
    const starter = start && (await readFile(new URL('./runProject.js', import.meta.url), 'utf8'));
    const previewEntry = adapter.entry({
        component,
        style,
        boot: [starter, boot].join('\n'),
        path,
        setup: project.setup && join(root, project.setup),
        start: start && startCode(root, start, await shownIn(root, start, path)),
        source: reactSource,
    });
    let original: EntrySource | undefined;
    let files: FileEdit[] = [];
    const texts: Record<string, string> = {};
    const images = new Set<string>();
    const graph = previewGraph(
        project,
        component,
        !! virtual?.has(component),
        sourceOf,
        start && join(root, start.path),
    );
    const canvasFields = new Map<string, ReturnType<typeof usageFields>>();
    const childBindings = new Map<
        string,
        { child: NonNullable<ReturnType<typeof inspectReact>>; file: string }
    >();

    const starts = [start?.path, project.setup].map((file) => file && join(root, file));
    const stored = storedModules(
        root,
        outline || part ? undefined : project.modules,
        (file) => file === component || !! virtual?.has(file) || starts.includes(file),
        // The thread already compiled this stylesheet.
        (id, plugin) => !! ready && id === style && plugin.startsWith('@tailwindcss/'),
    );
    const styles = previewStyles({
        project,
        style,
        styleText,
        tokens,
        virtual,
        sourceOf,
        stored: (id) => !! stored.find(id) || (!! ready && id === style),
    });
    const marked =
        tailwind && style && buildStyle && ! outline && ! part && ! project.links?.length
            ? styles.markSheet(tailwindText + '\n')
            : undefined;
    const sheetReady =
        marked &&
        compileSheet(project, {
            project: { root, config },
            style: style!,
            text: marked.code,
            candidates,
            mode: adapter.mode,
        });
    const imported = appImages();
    const failed = new Set<string>();
    const diagnostics = { aliases: [] as string[], plugins: [] as string[], tailwind: !! tailwind };
    // Rolldown wraps plugin exceptions. Retain the typed cause for HTTP 409.
    let conflict: SourceConflict | undefined;
    let stopped = false;
    // The components of this bundle that another version can replace.
    const parts = new Set<string>();
    let compiledPart: string | undefined;

    function changed(message: string): never {
        conflict = new SourceConflict(message);
        throw conflict;
    }

    const built = await build({
        ...loaded.config,
        define: {
            ...loaded.config.define,
            'process.env.NODE_ENV': JSON.stringify('production'),
            // A setup file can leave out imports that only other components need.
            'import.meta.env.PENBEND_PATH': JSON.stringify(path),
        },
        configFile: false,
        root,
        mode: adapter.mode,
        logLevel: 'silent',
        publicDir: false,
        plugins: [
            stored.plugin,
            ...(start ? [captureStart(entry, root)] : []),
            ...(start && pageName(path) ? [showInApp(component, entry)] : []),
            ...(start ? [leaveOutPages(project, component, start.path, pages)] : []),
            {
                name: 'canvas-entry',
                enforce: 'pre',
                configResolved(resolved): void {
                    diagnostics.aliases = resolved.resolve.alias
                        .filter((alias) => typeof alias.find === 'string')
                        .map((alias) => String(alias.find));
                    diagnostics.plugins = [
                        ...new Set(
                            resolved.plugins
                                .map((plugin) => plugin.name)
                                .filter((name) => ! name.startsWith('vite:') || name === 'vite:vue'),
                        ),
                    ];
                },
                buildEnd(): void {
                    for (const id of project.used ? this.getModuleIds() : []) {
                        const file = relative(root, id.replace(/\?.*$/, ''));

                        if (isAbsolute(id) && inProject(file)) {
                            project.used!.add(file);
                        }
                    }
                },
                resolveId: {
                    filter: virtual ? {} : { id: exactly(entry) },
                    async handler(id, importer): Promise<string | undefined> {
                        if (virtual) {
                            const file =
                                importer && id.startsWith('.')
                                    ? resolve(dirname(importer), id)
                                    : id;

                            if (virtual.has(file)) {
                                return file;
                            }

                            if (importer && id.startsWith('.')) {
                                const matches = ['.tsx', '.jsx']
                                    .map((ext) => file + ext)
                                    .filter((path) => virtual.has(path));

                                if (matches.length) {
                                    const existing = await this.resolve(id, importer, {
                                        skipSelf: true,
                                    });

                                    if (
                                        matches.length > 1 ||
                                        (existing && existing.id !== matches[0])
                                    ) {
                                        throw new Error('Ambiguous component import ' + id);
                                    }

                                    return matches[0];
                                }
                            }
                        }

                        if (id === entry) {
                            return entry;
                        }
                    },
                },
                transform: {
                    filter: editableFiles(project),
                    async handler(code, id): Promise<string | undefined> {
                        const known = stored.find(id);
                        const text = known?.source ?? code;

                        if (capabilities(id) && indexable(relative(root, id))) {
                            styles.references.set(relative(root, id), text);
                        }

                        if (
                            virtual &&
                            ! virtual.has(id) &&
                            ! (stylesheet !== undefined && id === style) &&
                            id !== entry &&
                            isAbsolute(id) &&
                            ! /[?#\0]/.test(id)
                        ) {
                            const path = sourcePath(project, id);

                            if (canPreview(path) && ! inputs.has(path)) {
                                inputs.set(path, await sourceDigest(project, path));
                            }
                        }

                        if (id !== entry && isAbsolute(id) && ! /[?#\0]/.test(id)) {
                            const local = sourcePath(project, id);

                            if (canPreview(local) && ! watched.has(local)) {
                                const replacement = virtual?.get(id);

                                if (replacement !== undefined) {
                                    watched.set(local, hash(replacement));
                                } else {
                                    const revision =
                                        inputs.get(local) ??
                                        (await sourceDigest(project, local).catch(() => undefined));

                                    if (revision) {
                                        watched.set(local, revision);
                                    }
                                }
                            }
                        }

                        if (known) {
                            return;
                        }

                        const resolveModule = async (
                            specifier: string,
                            importer: string,
                        ): Promise<string | undefined> => {
                            return (await this.resolve(specifier, importer, { skipSelf: false }))
                                ?.id;
                        };

                        // A person can open every project component on the page, at each depth.
                        async function markLayers(source: string): Promise<string | undefined> {
                            if (/[?#\0]/.test(id) || ! canPreview(sourcePath(project, id))) {
                                return;
                            }

                            try {
                                if (react && isReact(id)) {
                                    return markReactPropText(source);
                                }

                                if (! react && id.endsWith('.vue')) {
                                    const imports = await vueImports(
                                        project,
                                        source,
                                        id,
                                        resolveModule,
                                    );

                                    return instrumentEntry(
                                        source,
                                        undefined,
                                        undefined,
                                        imports,
                                        true,
                                    ).code;
                                }
                            } catch {
                                // The page still works. Opening this component reports the problem.
                            }
                        }

                        if (id !== component || part === 'layer') {
                            return markLayers(text);
                        }

                        // Tailwind's output decides what each class of the component does.
                        if (tailwind && style) {
                            await this.load({ id: style });
                        }

                        if (proposal && 'before' in proposal && proposal.before !== text) {
                            throw new Error(
                                'Vite transformed the original source. Use draft export.',
                            );
                        }

                        let structure: Structure | undefined;

                        if (proposal && 'draft' in proposal) {
                            structure = proposal.draft;
                        } else if (proposal && 'edits' in proposal) {
                            structure = proposal.structure;
                        }

                        if (structure && structure.version !== hash(text)) {
                            changed(
                                'Source changed on disk. Reset the template draft or reconnect the original file.',
                            );
                        }

                        async function parameters(
                            code: string,
                            file: string,
                            exportName?: string,
                        ): Promise<PropSchema> {
                            try {
                                return await readPropSchema(
                                    code,
                                    file,
                                    async (specifier, importer) => {
                                        const resolved = await resolveModule(specifier, importer);

                                        if (! resolved || ! /\.[jt]sx?$/.test(resolved)) {
                                            return;
                                        }

                                        const local = sourcePath(project, resolved);

                                        if (! canPreview(local)) {
                                            return;
                                        }

                                        const revision = await sourceDigest(project, local);
                                        const source = await sourceOf(resolved);

                                        if (hash(source) !== revision) {
                                            return;
                                        }

                                        watched.set(local, revision);

                                        if (virtual && ! virtual.has(resolved)) {
                                            inputs.set(local, revision);
                                        }

                                        return { source, file: resolved };
                                    },
                                    exportName,
                                );
                            } catch {
                                return {};
                            }
                        }

                        // The props of a page and its parts can differ, so read them by component.
                        async function readInputs(entry: EntrySource): Promise<void> {
                            entry.schema = await parameters(entry.source, id);

                            for (const [name, inputs] of Object.entries(entry.components ?? {})) {
                                inputs.schema = await parameters(entry.source, id, name);
                            }
                        }

                        const defaults = structure?.steps.find(({ kind }) => kind === 'defaults');
                        const resolvedVue = react
                            ? undefined
                            : await vueImports(project, text, id, resolveModule);
                        const components = componentGraph({
                            root,
                            read: async (file) => sourceOf(file),
                            resolve: resolveModule,
                        });
                        const imports =
                            structure &&
                            (await (react ? planReactImports : planImports)(
                                text,
                                id,
                                structure.steps,
                                async (path) => locate(path),
                                async (specifier) => {
                                    const planned = resolve(dirname(id), specifier);

                                    if (specifier.startsWith('.') && virtual?.has(planned)) {
                                        return planned;
                                    }

                                    return resolveModule(specifier, id);
                                },
                                async (file) => sourceOf(await locate(sourcePath(project, file))),
                                await imageAddresses(
                                    project,
                                    insertedImages(structure),
                                    path,
                                    publicPath,
                                ),
                                await components.imports(id),
                            ));
                        const openText = textFiles(project, resolveModule, async (file, local) => {
                            const source = await sourceOf(file);
                            const revision = hash(source);
                            watched.set(local, revision);
                            texts[local] = source;

                            if (virtual && ! virtual.has(file)) {
                                inputs.set(local, revision);
                            }

                            return source;
                        });

                        // Give each text and class its places in the code, and keep only the files
                        // with such a place.
                        async function findCode(result: Instrumented): Promise<void> {
                            const { entry, expressions, classes } = result;
                            await findPlaces(
                                result,
                                id,
                                openText,
                                (name) => !! compiled?.classes.has(name),
                            );
                            const places = [
                                ...expressions.flatMap(({ text }) => text.places),
                                ...classes.flatMap(({ list }) => list.places),
                            ];
                            const paths = places.flatMap(({ path }) => path ?? []);

                            if (compiled) {
                                const used = places.map(({ value }) => value);
                                entry.utilities = classTable(
                                    choices,
                                    compiled,
                                    [entry.source, ...used].join(' '),
                                );
                            }

                            if (paths.length) {
                                entry.files = Object.fromEntries(
                                    paths.map((path) => [path, texts[path]]),
                                );
                            }
                        }

                        const parsed: Instrumented = structure
                            ? restructure(
                                  text,
                                  structure.steps,
                                  !! tailwind,
                                  imports,
                                  (name, code) => {
                                      const file = join(root, name);

                                      if (virtual?.get(file) !== '') {
                                          throw new Error(
                                              'Review the extracted component together with its page.',
                                          );
                                      }

                                      virtual.set(file, code);
                                  },
                                  react,
                                  resolvedVue,
                                  defaults &&
                                      (await parameters(
                                          text,
                                          id,
                                          'exportName' in defaults
                                              ? defaults.exportName
                                              : undefined,
                                      )),
                              )
                            : (react ? instrumentReact : instrumentEntry)(
                                  text,
                                  !! tailwind,
                                  undefined,
                                  resolvedVue,
                              );

                        if (
                            structure?.reviewed &&
                            structure.reviewed !== hash(parsed.entry.source)
                        ) {
                            changed(
                                'The component imports changed. Refresh the preview and review again.',
                            );
                        }

                        if (imports) {
                            for (const [path, name] of imports.names) {
                                if (
                                    parsed.entry.sites.some(
                                        (site) =>
                                            (site.id.startsWith('n') ||
                                                structure?.steps.some(
                                                    (step) =>
                                                        step.kind === 'swap' && step.id === site.id,
                                                )) &&
                                            site.name === name,
                                    )
                                ) {
                                    graph.inserted.add(join(root, path));
                                }
                            }
                        }

                        const declarations = new Map<
                            string,
                            {
                                props: ReturnType<typeof declaredProps>;
                                schema?: PropSchema;
                                componentPath?: string;
                                outlets?: string[];
                            }
                        >();

                        for (const site of targets(parsed.entry)) {
                            if (site.element && ! site.element.forwarded) {
                                continue;
                            }

                            const tag = importName(site.name);

                            if (! declarations.has(tag)) {
                                let outlets: string[] | undefined;
                                let props = {};
                                let childSchema: PropSchema | undefined;
                                let componentPath: string | undefined;

                                try {
                                    const specifier = parsed.imports.get(tag)!;
                                    const planned = resolve(dirname(id), specifier);
                                    const resolved =
                                        specifier.startsWith('.') && virtual?.has(planned)
                                            ? { id: planned }
                                            : await this.resolve(specifier, id, {
                                                  skipSelf: false,
                                              });

                                    const source =
                                        react && site.importName
                                            ? await components.find(specifier, site.importName, id)
                                            : undefined;
                                    const target = source?.file ?? resolved?.id;

                                    if (react && target && isReact(target)) {
                                        const name = source?.name ?? site.importName;
                                        const file = await locate(relative(root, target));
                                        const childSource = await sourceOf(file);
                                        childSchema = await parameters(childSource, file, name);
                                        const child = inspectReact(childSource, name);

                                        if (child) {
                                            if (selectable(childSource, child)) {
                                                componentPath = relative(root, file);
                                            }

                                            childBindings.set(tag, { child, file });

                                            if (child.children) {
                                                outlets = ['default'];
                                            }
                                        }
                                    } else if (! react && resolved?.id.endsWith('.vue')) {
                                        const file = await locate(sourcePath(project, resolved.id));
                                        componentPath = sourcePath(project, file);
                                        const childSource = await sourceOf(file);
                                        childSchema = await parameters(childSource, file);
                                        props = declaredProps(childSource, undefined, file);

                                        if (childSource.includes('<slot')) {
                                            outlets = Object.keys(
                                                instrumentEntry(childSource).entry.slots ?? {},
                                            );
                                        }
                                    }
                                } catch {
                                    /* Leave unresolved imports export-only. */
                                }

                                declarations.set(tag, {
                                    props,
                                    componentPath,
                                    outlets,
                                    schema: childSchema,
                                });
                            }

                            const { outlets, ...declaration } = declarations.get(tag)!;

                            if (site.element) {
                                site.componentPath = declaration.componentPath;
                                site.schema = declaration.schema;
                                continue;
                            }

                            Object.assign(site, declaration);
                            const binding = childBindings.get(tag);

                            if (binding) {
                                const fields = usageFields(binding.child, site, binding.file);
                                site.props = Object.fromEntries(
                                    fields.map((field) => [field.key, field.kind]),
                                );
                            }

                            for (const [name, field] of Object.entries(site.schema ?? {})) {
                                if (
                                    field.kind === 'string' ||
                                    field.kind === 'number' ||
                                    field.kind === 'boolean'
                                ) {
                                    site.props ??= {};
                                    site.props[name] = field.kind;
                                }
                            }

                            if (site.slotTemplates && outlets?.length) {
                                site.emptySlots = outlets.filter(
                                    (key) => site.slotTemplates![key] !== null,
                                );
                            }
                        }

                        await findCode(parsed);
                        let result = parsed;

                        if (proposal && 'edits' in proposal) {
                            const next = proposedEntry(
                                parsed.entry,
                                proposal,
                                !! tailwind,
                                requested,
                                resolvedVue,
                            );
                            await findCode(next);
                            files = next.files;
                            result = next;
                        }

                        for (const site of result.entry.sites) {
                            const binding = childBindings.get(site.name);

                            if (binding) {
                                canvasFields.set(
                                    site.id,
                                    usageFields(binding.child, site, binding.file),
                                );
                            }
                        }

                        await readInputs(result.entry);
                        styles.references.set(path, result.entry.source);
                        original = result.entry;

                        if (compiled) {
                            verifyUtilities(compiled, requested);
                        }

                        if (outline || (proposal && 'edits' in proposal && proposal.sourceOnly)) {
                            stopped = true;
                            throw new Error('The proposed source is ready.');
                        }

                        return result.code;
                    },
                },
                load: {
                    filter: editableFiles(project),
                    async handler(id): Promise<string | undefined> {
                        if (virtual?.has(id)) {
                            return virtual.get(id);
                        }

                        if (id === style && buildStyle !== undefined) {
                            ready = await sheetReady;

                            if (ready) {
                                styles.sources.push(...marked!.sources);
                            }

                            return ready ?? buildStyle;
                        }

                        if (id !== entry) {
                            return;
                        }

                        return previewEntry;
                    },
                },
            },
            graph.plugin,
            styles.plugin,
            publicImages(project, publicPath, images),
            ...(loaded.config.plugins || []),
            leaveOutFinish(failed),
            imported.plugin,
            ...(outline ? [] : [guardMissing(project)]),
            ...(react || outline || part ? [] : [registerParts(project, parts)]),
            part && {
                name: 'penbend-part',
                moduleParsed({ id, code }): void {
                    // The other modules are in the page already.
                    if (part && id === component) {
                        compiledPart = code ?? undefined;
                        stopped = true;
                        throw new Error('The component is ready.');
                    }
                },
            },
            {
                name: 'penbend-compiled-classes',
                enforce: 'pre',
                transform: {
                    filter: { id: exactly(style ?? '') },
                    handler(code, id): void {
                        if (tailwind && id === style) {
                            compiled = readClasses(postcss.parse(code));
                            choices = compiledFamilies(families, compiled, classSource);
                        }
                    },
                },
            },
        ],
        build: {
            write: false,
            emptyOutDir: false,
            copyPublicDir: false,
            minify: true,
            cssMinify: false,
            sourcemap: false,
            lib: {
                entry,
                formats: ['es'],
                fileName: 'preview',
                cssFileName: 'preview',
            },
            cssCodeSplit: false,
            manifest: false,
            rolldownOptions: {
                input: entry,
                output: { codeSplitting: false },
                // Load only the icons that a page uses, not all files of an icon package.
                experimental: { lazyBarrel: true },
            },
        },
    }).catch((error) => {
        if (! stopped) {
            throw conflict ?? error;
        }
    });
    const { script: bundled, sheet } = built
        ? previewBundle(built, entry)
        : { script: '', sheet: '' };
    const script = imported.restore(bundled, (id) => graph.reached.has(id));
    const { colors, palette, measures, theme } = styles.analyze(sheet);
    const answers = await readAnswers(root);
    const sheets = await iconSheets(root, publicPath, script);

    if (answers) {
        watched.set(answersPath, await sourceDigest(project, answersPath));
    }

    if (original) {
        watched.set(path, hash(original.source));
    }

    // Another component of the application must not refresh this preview.
    if (start && ! graph.root) {
        const own = new Set([path, start.path, ...graph.dependencies]);

        for (const file of watched.keys()) {
            if (capabilities(file) && ! own.has(file)) {
                watched.delete(file);
            }
        }
    }

    const code =
        (answers ? 'window.$canvasAnswers=' + JSON.stringify(answers) + ';\n' : '') +
        (sheets ? 'window.$canvasSheets=' + JSON.stringify(sheets) + ';\n' : '') +
        browser +
        frameImages +
        missing +
        '\n' +
        (react
            ? 'window.$canvasFields=' +
              JSON.stringify(Object.fromEntries(canvasFields)) +
              ';\nwindow.$canvasNeeded=' +
              JSON.stringify(
                  Object.fromEntries(
                      components.map((component) => [
                          component.name,
                          neededProps(
                              component,
                              original && componentIn(original, component.name).schema,
                          ),
                      ]),
                  ),
              ) +
              ';\n'
            : '') +
        script;

    return {
        theme,
        styleSources: styles.sources,
        exportName: components[0]?.name,
        watched: [...watched.entries()],
        inputs: [...inputs.entries()].sort(([first], [second]) => first.localeCompare(second)),
        dependencies: [...graph.dependencies].sort(),
        diagnostics: { ...diagnostics, ...(failed.size ? { failed: [...failed] } : {}) },
        js: outline || part ? '' : code,
        ...(parts.size ? { parts: registeredParts(script, parts, graph.ready) } : {}),
        ...(part
            ? {
                  part:
                      compiledPart &&
                      partCode(
                          compiledPart,
                          Object.keys(loaded.config.define ?? {}),
                          (await import('vite')).parseAst,
                      ),
              }
            : {}),
        css: sheet,
        colors,
        palette,
        measures,
        entry: original,
        ...(answers ? { answers } : {}),
        ...((project.setup ?? start) ? { start: project.setup ?? start?.path } : {}),
        version: original && hash(original.source),
        ...(files.length ? { files } : {}),
        ...(images.size ? { images: [...images] } : {}),
    };
}

function fingerprint(preview: Awaited<ReturnType<typeof buildPreview>>): string {
    const revisions = preview.watched?.slice().sort(([left], [right]) => left.localeCompare(right));

    return hash(JSON.stringify([preview.version, preview.js, preview.css, revisions]));
}

export async function reviewPreview(
    project: Project,
    path: string,
    version: string,
    edits: NestedValues,
    structure?: Structure,
    virtual?: Map<string, string>,
    sourceOnly?: boolean,
): Promise<CompiledPreview & { fingerprint: string }> {
    const file = await componentFile(project, path);
    const before = await readFile(file, 'utf8');

    if (hash(before) !== version) {
        throw new SourceConflict('Source changed on disk. Refresh before reviewing.', before);
    }

    const preview = await buildPreview(
        project,
        path,
        { before, edits, structure, sourceOnly },
        virtual,
    );

    if (! preview.entry || (preview.entry.source === before && ! preview.files)) {
        throw new Error('No source changes selected.');
    }

    const current = await readFile(await componentFile(project, path), 'utf8');

    if (current !== before) {
        throw new SourceConflict('Source changed during review.', current);
    }

    return { ...preview, fingerprint: fingerprint(preview) };
}

export async function applyPreview(
    project: Project,
    path: string,
    version: string,
    edits: NestedValues,
    isConnected: () => boolean,
    structure?: Structure,
    reviewedBuild?: string,
): Promise<CompiledPreview> {
    if (
        linkedSource(project, path) ||
        ! capabilities(path)?.sourceEdits ||
        ! edits ||
        typeof edits !== 'object' ||
        (Array.isArray(edits) && edits.length > 0)
    ) {
        throw new Error('Invalid prop edits.');
    }

    if (createdComponents(structure).length) {
        throw new Error('Review the page and its new components together.');
    }

    return reviewedWrite(project, path, version, isConnected, async (before) => {
        const preview = await buildPreview(project, path, { before, edits, structure });

        if (preview.files) {
            throw new Error(
                'Review the component together with the file that holds its text or classes.',
            );
        }

        if (preview.images) {
            throw new Error('Review the component together with its new images.');
        }

        if (! preview.entry || preview.entry.source === before) {
            throw new Error('Unable to verify the updated component source.');
        }

        if (reviewedBuild !== undefined && fingerprint(preview) !== reviewedBuild) {
            throw new SourceConflict(
                'The compiled result changed since visual review. Refresh previews and review again.',
            );
        }

        return { code: preview.entry.source, result: preview };
    });
}

export async function applyTheme(
    project: Project,
    path: string,
    version: string,
    edits: Record<string, string>,
    entries: { path: string; version: string }[],
    isConnected: () => boolean,
): Promise<CompiledPreview[]> {
    if (! project.css || path !== project.css) {
        throw new SourceConflict('The connected stylesheet changed. Refresh previews.');
    }

    if (! entries.length) {
        throw new Error('Reconnect a preview before applying colors.');
    }

    return reviewedWrite(project, path, version, isConnected, async (before) => {
        const stylesheet = patchTheme(before, edits);
        const result: Awaited<ReturnType<typeof buildPreview>>[] = [];
        const verified = new Set<string>();

        for (const entry of entries) {
            const preview = await buildPreview(project, entry.path, { stylesheet });

            if (! entry.version || preview.version !== entry.version) {
                throw new SourceConflict(
                    entry.path + ' changed on disk. Check your drafts before refreshing previews.',
                );
            }

            for (const [name, value] of Object.entries(edits)) {
                const token = preview.colors[name] ?? preview.measures[name]?.value;

                if (token === undefined) {
                    continue;
                }

                if (normalizedToken(token) !== normalizedToken(value)) {
                    throw new Error('The compiled color differs for ' + name + '.');
                }

                verified.add(name);
            }

            result.push(preview);
        }

        if (verified.size !== Object.keys(edits).length) {
            throw new Error('Could not verify the selected colors in the rebuilt previews.');
        }

        return { code: stylesheet, result };
    });
}

interface DeclarationChange {
    entry: string;
    path: string;
    version: string;
    origin: string;
    property: string;
    value: string;
}

export async function reviewDeclaration(
    project: Project,
    change: DeclarationChange,
): Promise<{
    before: string;
    after: string;
    preview: CompiledPreview;
    baseline: Pick<CompiledPreview, 'js' | 'css'>;
    fingerprint: string;
}> {
    const { entry, path, version, origin, property, value } = change;

    if (! canPreview(path) || linkedSource(project, path) || ! /\.(css|vue)$/.test(path)) {
        throw new Error('Expected a local stylesheet or Vue component.');
    }

    const file = await fileAt(project.root, path);
    const before = await readFile(file, 'utf8');

    if (hash(before) !== version) {
        throw new SourceConflict('Styles changed. Refresh the preview before editing.');
    }

    const baseline = await buildPreview(project, entry);
    const target = baseline.styleSources?.find(
        (item) => item.path === path && item.origin === origin && item.property === property,
    );

    if (! target || target.version !== version) {
        throw new SourceConflict('This declaration is no longer in the preview.');
    }

    const after = patchDeclaration(target, before, value);
    const preview =
        path === project.css
            ? await buildPreview(project, entry, { stylesheet: after })
            : await buildPreview(project, entry, undefined, new Map([[file, after]]));

    if (
        ! preview.styleSources?.some(
            (item) => item.origin === origin && item.property === property && item.value === value,
        )
    ) {
        throw new Error('The preview could not verify the edited declaration.');
    }

    return {
        before,
        after,
        preview,
        baseline: { js: baseline.js, css: baseline.css },
        fingerprint: hash(
            JSON.stringify([entry, path, version, hash(after), fingerprint(preview)]),
        ),
    };
}

export async function applyDeclaration(
    project: Project,
    change: DeclarationChange,
    approval: string,
    isConnected: () => boolean,
): Promise<CompiledPreview> {
    return reviewedWrite(project, change.path, change.version, isConnected, async () => {
        const review = await reviewDeclaration(project, change);

        if (approval !== review.fingerprint) {
            throw new SourceConflict('The reviewed preview changed. Review it again.');
        }

        return { code: review.after, result: review.preview };
    });
}

async function reviewedWrite<T>(
    project: Project,
    path: string,
    version: string,
    isConnected: () => boolean,
    prepare: (before: string) => Promise<{ code: string; result: T }>,
): Promise<T> {
    async function check(): Promise<{ file: string; before: string }> {
        if (! isConnected()) {
            throw new SourceConflict(
                'The connection changed. Reconnect the project before you save.',
            );
        }

        const file = await fileAt(project.root, path);
        const bytes = await readFile(file);

        if (createHash('sha256').update(bytes).digest('hex') !== version) {
            throw new SourceConflict(
                'Source changed on disk. Your draft is intact. Download it before refreshing previews.',
                capabilities(path)?.sourceEdits ? bytes.toString('utf8') : undefined,
            );
        }

        return { file, before: bytes.toString('utf8') };
    }

    const { file, before } = await check();

    if (hash(before) !== version) {
        throw new Error('Expected UTF-8 source.');
    }

    const { code, result } = await prepare(before);
    await replaceFile(file, code, check);

    return result;
}
