import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import postcss from 'postcss';

import {
    canIndex,
    canPreview,
    catalogFile,
    type Entry,
    resolveColor,
    type Token,
} from '../resources/ts/catalog/scan.ts';
import { isReact } from '../resources/ts/playground/model.ts';
import { instrumentEntry, markPropText } from '../resources/ts/preview/instrument.ts';
import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    targets,
} from '../resources/ts/preview/nested.ts';
import { createdComponents } from '../resources/ts/preview/structure.ts';
import { normalizedToken, type Theme, tokenKind } from '../resources/ts/preview/theme.ts';
import { planImports } from './componentImports.ts';
import { frameFiles } from './generateVue.ts';
import { declaredProps } from './props.ts';
import { reactComponent } from './react.ts';
import { restructure } from './structure.ts';
import { classFields, utilityFamilies, verifyUtilities } from './tailwind.ts';
import { patchTheme, readTheme, tokenUsage } from './theme.ts';

import type { StaticStyle } from '../resources/ts/preview/elementStyle.ts';
import type { Structure } from '../resources/ts/preview/structure.ts';

export type Project = {
    setup?: string
    root: string
    name: string
    id: string
    config: string
    css?: string
}
function indexable(path: string) {
    return canIndex(path) || (isReact(path) && canPreview(path) && ! /\.(test|spec|stories)\.[jt]sx$/.test(path));
}
async function checkedFile(root: string, path: string, preview = false) {
    if (! (preview ? indexable(path) : canIndex(path)) || path.includes('\\') || /[?#\0]/.test(path))
        throw Error('Invalid project path.');
    const file = join(root, path);
    const info = await lstat(file);
    if (! info.isFile() || (await realpath(file)) !== file)
        throw Error('Invalid or linked project file.');
    return { file, size: info.size };
}

export async function previewFile(root: string, path: string) {
    return (await checkedFile(root, path, true)).file;
}

export async function fileAt(root: string, path: string) {
    return (await checkedFile(root, path)).file;
}

export async function viteProject(dir: string, style?: string): Promise<Project> {
    const root = await realpath(dir);
    const name = basename(root);
    const files = await readdir(root);
    const config = files.find((f) => /^vite\.config\.[cm]?[jt]s$/.test(f));
    if (! config || ! (await lstat(join(root, config))).isFile())
        throw Error('Choose a project with a Vite configuration file.');
    let css = style;
    if (! css) {
        for (const ext of ['ts', 'js', 'tsx', 'jsx']) {
            try {
                const file = join(root, 'src/main.' + ext);
                if (await realpath(file) !== file || (await lstat(file)).size > 500000) continue;
                const text = await readFile(file, 'utf8');
                const match = /^\s*import\s*['"](\.\/[^'"]+\.css)['"]/m.exec(text);
                if (! match) continue;
                const candidate = 'src/' + match[1].slice(2);
                await fileAt(root, candidate);
                css = candidate;
                break;
            } catch { /* Continue with conventional stylesheets. */ }
        }
    }
    if (! css) {
        for (const candidate of [
            'resources/css/app.css',
            'src/style.css',
            'src/assets/main.css',
            'src/index.css',
            'src/main.css',
        ]) {
            try {
                await fileAt(root, candidate);
                css = candidate;
                break;
            } catch { /* Try the next conventional stylesheet. */ }
        }
    }
    if (css) {
        if (! css.endsWith('.css')) throw Error('Expected a project-relative CSS file.');
        await fileAt(root, css);
    }
    const id = createHash('sha256').update(root).digest('hex').slice(0, 24);
    const setup = ['penbend.preview.ts', 'penbend.preview.js']
        .find((file) => files.includes(file));
    if (setup && ! (await lstat(join(root, setup))).isFile())
        throw Error('Preview setup must be a regular file.');
    return { root, name, id, config: join(root, config), css, setup };
}

export async function indexProject(project: Project) {
    const { root, name, id, css } = project;
    const entries: Entry[] = [];
    const stack: string[] = [];
    // The catalog only reads metadata. Match paths encountered by the normal
    // walk, so custom page entries cannot opt files into the project.
    const pages = new Set<string>();
    const excluded = new Set<string>();
    try {
        const manifest = join(root, 'package.json');
        if ((await lstat(manifest)).isFile() && (await lstat(manifest)).size < 500_000) {
            const pkg = JSON.parse(await readFile(manifest, 'utf8'));
            const settings = pkg.penbend;
            if (Array.isArray(settings?.pages))
                for (const path of settings.pages) if (typeof path === 'string') pages.add(path);
            if (Array.isArray(settings?.exclude))
                for (const path of settings.exclude) if (typeof path === 'string') excluded.add(path);
            const deps = { ...pkg.dependencies, ...pkg.devDependencies };
            for (const [name, label] of Object.entries({
                vue: 'Vue',
                react: 'React',
                'laravel-vite-plugin': 'Laravel',
                '@inertiajs/vue3': 'Inertia',
                tailwindcss: 'Tailwind CSS',
                typescript: 'TypeScript',
            }))
                if (typeof deps[name] === 'string') stack.push(label);
        }
    } catch {
        /* Projects can inherit their workspace dependencies. */
    }
    const folders: string[] = [];
    const files: string[] = [];
    let skipped = 0;
    async function visit(directory: string) {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const file = join(directory, entry.name);
            const path = relative(root, file);
            if (excluded.has(path)) continue;
            if (entry.isDirectory()) {
                if (canIndex(path + '/entry.vue')) {
                    if (/(^|\/)(pages|views|components)(\/|$)/i.test(path) && /^[\w/-]+$/.test(path))
                        folders.push(path);
                    await visit(file);
                }
                continue;
            }
            if (entry.isFile() && indexable(path) && (! isReact(path) || stack.includes('React') || ! stack.includes('Vue')))
                files.push(path);
        }
    }
    await visit(root);
    // Keep file reads bounded even for libraries with thousands of components.
    const queue = files.values();
    async function scan() {
        for (const path of queue) {
            try {
                const { file, size } = await checkedFile(root, path, true);
                if (size > 2_000_000) {
                    skipped ++;
                    continue;
                }
                const text = await readFile(file, 'utf8');
                if (isReact(path) && ! reactComponent(text)) continue;
                const item = catalogFile(name + '/' + path, text);
                if (item.type === 'component' && pages.has(path)) item.type = 'page';
                entries.push(item);
            } catch {
                skipped ++;
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(8, files.length) }, scan));
    return {
        id,
        name,
        css,
        stack,
        config: basename(project.config),
        setup: project.setup,
        skipped,
        folders: folders.sort((a, b) => a.length - b.length || a.localeCompare(b)),
        entries: entries.sort((a, b) => a.path.localeCompare(b.path)),
    };
}

export const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export class SourceConflict extends Error {
    disk?: string;
    constructor(message: string, disk?: string) {
        super(message);
        if (disk !== undefined && Buffer.byteLength(disk) <= 2_000_000) this.disk = disk;
    }
}
type Proposal = { before: string; edits: NestedValues; structure?: Structure }

function proposedEntry(
    entry: EntrySource,
    { before, edits, structure }: Proposal,
    utilities: Parameters<typeof instrumentEntry>[1],
    requested: Map<string, string>,
) {
    const original = targets(entry);
    for (const [id, values] of Object.entries(edits)) {
        const site = original.find((s) => s.id === id);
        if (! site || ! values || typeof values !== 'object' || Array.isArray(values))
            throw Error('Invalid component props.');
        if (site.element) {
            for (const field of site.element.classes?.fields ?? []) {
                const value = values[field.key];
                if (typeof value === 'string') {
                    if (field.current) requested.set(field.current, field.property);
                    if (value) requested.set(value, field.property);
                }
            }
            continue; // patchEntry validates the utility, CSS property and value.
        }
        for (const [key, value] of Object.entries(values)) {
            if (
                (key === '$text' && site.slotText) ||
                (key.startsWith('$slot-') && Object.hasOwn(site.namedTexts ?? {}, key.slice(6)))
            )
                continue; // Validated by patchEntry against the literal range.
            if (
                ! Object.hasOwn(site.props ?? {}, key) ||
                site.props?.[key] !== typeof value ||
                (typeof value === 'number' && ! Number.isFinite(value)) ||
                (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
                site.attrs.filter((a) => a.key === key).length > 1
            )
                throw Error('Unsupported prop or value for ' + site.name + '.' + key);
        }
    }
    const patched = patchEntry(entry, edits);
    if (! patched.changes.length && (! structure || patched.code === before))
        throw Error('No source changes selected.');
    const next = instrumentEntry(patched.code, utilities);
    const updated = targets(next.entry);
    if (
        updated.length !== original.length ||
        updated.some((s, i) => s.name !== original[i].name || !! s.element !== !! original[i].element)
    )
        throw Error('Cannot safely match components after editing.');
    for (const [i, site] of next.entry.sites.entries()) {
        site.props = entry.sites[i].props;
        site.componentPath = entry.sites[i].componentPath;
        site.emptySlots = entry.sites[i].emptySlots;
    }
    return next;
}

// Outside the proposed files, pin local Vue, JS, TS and CSS modules, configured CSS
// entry, project setup and Vite config during a grouped review. These hashes
// also detect edits that compile to identical JS and CSS.
type Inputs = [string, string][]
async function sourceDigest(project: Project, path: string) {
    try {
        const file = join(project.root, path);
        if (
            file === project.config ||
            path === project.setup ||
            (canPreview(path) && /\.[jt]s$/i.test(path) && ! /[\\?#\0]/.test(path))
        ) {
            if ((await realpath(file)) !== file || ! (await lstat(file)).isFile()) throw Error();
        } else await fileAt(project.root, path);
        return createHash('sha256')
            .update(await readFile(file))
            .digest('hex');
    } catch {
        throw new SourceConflict(path + ' is no longer available. Review again.');
    }
}
export async function checkInputs(project: Project, files: { preview: { inputs: Inputs } }[]) {
    const expected = new Map<string, string>();
    for (const f of files)
        for (const [path, digest] of f.preview.inputs) {
            if (expected.has(path) && expected.get(path) !== digest)
                throw new SourceConflict(path + ' changed between previews. Review again.');
            expected.set(path, digest);
        }
    for (const [path, digest] of expected) {
        if ((await sourceDigest(project, path)) !== digest)
            throw new SourceConflict(path + ' changed since review. Refresh and retry.');
    }
}
// Assemble the live page using only validated edits against matching saved versions.
export async function renderShared(
    project: Project,
    path: string,
    structure?: Structure,
    shared: import('./changeSet.ts').Proposal[] = [],
) {
    if (! Array.isArray(shared) || shared.length > 6)
        throw Error('Choose up to six shared component drafts.');
    const sources = new Map<string, string>();
    for (const input of shared) {
        if (input.path === path || createdComponents(input.structure).length)
            throw Error('Invalid shared component.');
        const result = await reviewPreview(
            project,
            input.path,
            input.version,
            input.edits,
            input.structure,
        );
        sources.set(await fileAt(project.root, input.path), result.entry!.source);
    }
    return buildPreview(
        project,
        path,
        structure ? { draft: structure } : undefined,
        undefined,
        sources.size ? sources : undefined,
    );
}

export async function buildPreview(
    project: Project,
    path: string,
    proposal?: Proposal | { stylesheet: string } | { draft: Structure },
    observation?: { file: string; original: string; replacement: string },
    virtual?: Map<string, string>,
) {
    const { root, config, css } = project;
    const react = isReact(path);
    if (! react && ! path.endsWith('.vue')) throw Error('Invalid component file.');
    if (react && (proposal || virtual || observation)) throw Error('React supports canvas previews and instance props only.');
    if (proposal && 'draft' in proposal && createdComponents(proposal.draft).length) {
        virtual = new Map([...(virtual ?? []), ...(await frameFiles(project, proposal.draft))]);
    }
    const locate = (path: string) =>
        virtual?.has(join(root, path)) ? join(root, path) : fileAt(root, path);
    const sourceOf = (file: string) => virtual?.get(file) ?? readFile(file, 'utf8');
    const component = react ? await previewFile(root, path) : await locate(path);
    const style = css ? await fileAt(root, css) : undefined;
    const stylesheet = proposal && 'stylesheet' in proposal ? proposal.stylesheet : undefined;
    const styleText = style ? (stylesheet ?? (await readFile(style, 'utf8'))) : undefined;
    const inputs = new Map<string, string>();
    if (virtual) {
        const name = basename(config);
        inputs.set(name, await sourceDigest(project, name));
        if (project.setup) inputs.set(project.setup, await sourceDigest(project, project.setup));
        if (css && styleText !== undefined && stylesheet === undefined) inputs.set(css, hash(styleText));
    }
    const { build, loadConfigFromFile } = await import('vite');
    // Keep prop types available to the inspector, including type-only defineProps.
    process.env.NODE_ENV = react ? 'production' : 'development';
    const env = { command: 'build' as const, mode: react ? 'production' : 'development' };
    const loaded = await loadConfigFromFile(env, config, root, 'silent', undefined, 'runner');
    if (! loaded) throw Error('Unable to load Vite configuration.');
    const tailwind =
        styleText &&
        /@import\s+["']tailwindcss["']/.test(styleText) &&
        loaded.config.plugins
            ?.flat(3)
            .some(
                (plugin) =>
                    plugin && 'name' in plugin && plugin.name.startsWith('@tailwindcss/vite:generate'),
            );
    const families = tailwind
        ? utilityFamilies(
              styleText!,
              (await sourceOf(component)) + '\n' + (observation?.replacement ?? ''),
          )
        : [];
    const utilities = tailwind
        ? (value: string, style?: StaticStyle, container?: boolean, root?: boolean) =>
              classFields(value, style, families, container, root)
        : undefined;
    const requested = new Map<string, string>();
    // Scan unpublished files too. Otherwise the first published component can
    // change the generated CSS while a project is recovering its second file.
    const candidates = families.flatMap((f) => f.choices);
    if (tailwind && virtual) {
        const { Scanner } = await import('@tailwindcss/oxide');
        const scanner = new Scanner({ sources: [] });
        const sources = Array.from(virtual.values(), (content) => ({ content, extension: 'vue' }));
        candidates.push(
            ...scanner.scanFiles(sources).filter((name) => /^[a-zA-Z0-9._:-]{1,120}$/.test(name)),
        );
    }
    const buildStyle = tailwind
        ? styleText + '\n@source inline("' + candidates.join(' ') + '");\n'
        : stylesheet;
    const entry = join(root, '__canvas_preview__.js');
    const boot = await readFile(new URL(react ? '../resources/ts/preview/react.js' : '../resources/ts/preview/boot.js', import.meta.url), 'utf8');
    const exported = react ? reactComponent(await sourceOf(component)) : undefined;
    if (react && ! exported) throw Error('Use a default export or a single named React component.');
    let original: EntrySource | undefined;
    const inserted = new Set<string>();
    const directChildren = new Set<string>();
    const references = new Map<string, string>();
    if (css && styleText) references.set(css, styleText);
    const dependencies = new Set<string>();
    const usage: { relation: 'direct' | 'indirect' | 'dynamic' | 'none' } = { relation: 'none' };
    const diagnostics = { aliases: [] as string[], plugins: [] as string[], tailwind: !! tailwind };
    // Rolldown wraps plugin exceptions. Retain the typed cause for HTTP 409.
    let conflict: SourceConflict | undefined;
    function changed(message: string): never {
        conflict = new SourceConflict(message);
        throw conflict;
    }
    const built = await build({
        ...loaded.config,
        define: { ...loaded.config.define, 'process.env.NODE_ENV': JSON.stringify('production') },
        configFile: false,
        root,
        mode: env.mode,
        logLevel: 'silent',
        publicDir: false,
        plugins: [
            {
                name: 'canvas-entry',
                enforce: 'pre',
                configResolved(resolved) {
                    diagnostics.aliases = resolved.resolve.alias
                        .filter((a) => typeof a.find === 'string')
                        .map((a) => String(a.find));
                    diagnostics.plugins = [
                        ...new Set(
                            resolved.plugins
                                .map((p) => p.name)
                                .filter((n) => ! n.startsWith('vite:') || n === 'vite:vue'),
                        ),
                    ];
                },
                resolveId(id, importer) {
                    if (virtual) {
                        const file = importer && id.startsWith('.') ? resolve(dirname(importer), id) : id;
                        if (virtual.has(file)) return file;
                    }
                    if (id === entry) return entry;
                },
                async transform(text, id) {
                    if (id.endsWith('.vue') && canIndex(relative(root, id)))
                        references.set(relative(root, id), text);
                    if (
                        virtual &&
                        ! virtual.has(id) &&
                        ! (stylesheet !== undefined && id === style) &&
                        id !== entry &&
                        isAbsolute(id) &&
                        ! /[?#\0]/.test(id)
                    ) {
                        const path = relative(root, id);
                        if (canPreview(path) && ! inputs.has(path))
                            inputs.set(path, await sourceDigest(project, path));
                    }
                    if (id === observation?.file) {
                        if (text !== observation.original)
                            changed('Shared component changed during preview. Refresh and retry.');
                        return directChildren.has(id)
                            ? markPropText(observation.replacement)
                            : observation.replacement;
                    }
                    if (react) return;
                    if (id !== component) return directChildren.has(id) ? markPropText(text) : undefined;
                    if (proposal && 'before' in proposal && proposal.before !== text)
                        throw Error('Vite transformed the original source. Use draft export.');
                    const structure =
                        proposal &&
                        ('draft' in proposal
                            ? proposal.draft
                            : 'edits' in proposal
                              ? proposal.structure
                              : undefined);
                    if (structure && structure.version !== hash(text))
                        changed(
                            'Source changed on disk. Reset the template draft or reconnect the original file.',
                        );
                    const imports =
                        structure &&
                        (await planImports(
                            text,
                            id,
                            structure.steps,
                            async (path) => locate(path),
                            async (specifier) => {
                                const planned = resolve(dirname(id), specifier);
                                if (specifier.startsWith('.') && virtual?.has(planned)) return planned;
                                return (await this.resolve(specifier, id))?.id;
                            },
                            async (file) => sourceOf(await locate(relative(root, file))),
                        ));
                    const parsed = structure
                        ? restructure(text, structure.steps, utilities, imports, (name, code) => {
                              const file = join(root, name);
                              if (virtual?.get(file) !== '')
                                  throw Error('Review the extracted component together with its page.');
                              virtual.set(file, code);
                          })
                        : instrumentEntry(text, utilities);
                    if (structure?.reviewed && structure.reviewed !== hash(parsed.entry.source))
                        changed('The component imports changed. Refresh the preview and review again.');
                    if (imports)
                        for (const [path, name] of imports.names) {
                            if (
                                parsed.entry.sites.some(
                                    (s) =>
                                        (s.id.startsWith('n') ||
                                            structure?.steps.some(
                                                (step) => step.kind === 'swap' && step.id === s.id,
                                            )) &&
                                        s.name === name,
                                )
                            )
                                inserted.add(join(root, path));
                        }
                    const declarations = new Map<
                        string,
                        {
                            props: ReturnType<typeof declaredProps>
                            componentPath?: string
                            outlets?: string[]
                        }
                    >();
                    for (const site of parsed.entry.sites) {
                        if (! declarations.has(site.name)) {
                            let outlets: string[] | undefined;
                            let props = {},
                                componentPath: string | undefined;
                            try {
                                const specifier = parsed.imports.get(site.name)!;
                                const planned = resolve(dirname(id), specifier);
                                const resolved =
                                    specifier.startsWith('.') && virtual?.has(planned)
                                        ? { id: planned }
                                        : await this.resolve(specifier, id);
                                if (resolved?.id.endsWith('.vue')) {
                                    const file = await locate(relative(root, resolved.id));
                                    componentPath = relative(root, file);
                                    directChildren.add(file);
                                    const childSource = await sourceOf(file);
                                    props = declaredProps(childSource, undefined, file);
                                    if (childSource.includes('<slot'))
                                        outlets = Object.keys(
                                            instrumentEntry(childSource).entry.slots ?? {},
                                        );
                                }
                            } catch {
                                /* Leave unresolved imports export-only. */
                            }
                            declarations.set(site.name, { props, componentPath, outlets });
                        }
                        const { outlets, ...declaration } = declarations.get(site.name)!;
                        Object.assign(site, declaration);
                        if (site.slotTemplates && outlets?.length)
                            site.emptySlots = outlets.filter((key) => site.slotTemplates![key] !== null);
                    }
                    const result =
                        proposal && 'edits' in proposal
                            ? proposedEntry(parsed.entry, proposal, utilities, requested)
                            : parsed;
                    references.set(path, result.entry.source);
                    original = result.entry;
                    return result.code;
                },
                buildEnd(error) {
                    if (error) return;
                    // Walk from the page only. A preview provider may import unrelated components.
                    const visited = new Set<string>();
                    const deferred: string[] = [];
                    // Vue may compile a TypeScript script block to a virtual submodule.
                    // Its imports are still direct imports of the page.
                    const direct = new Set(this.getModuleInfo(component)?.importedIds);
                    for (const id of direct) {
                        if (! id.startsWith(component + '?vue&')) continue;
                        for (const dependency of this.getModuleInfo(id)?.importedIds ?? [])
                            direct.add(dependency);
                    }
                    // Visit static paths first so they take precedence over a lazy path to the same module.
                    for (const stack of [[component], deferred]) {
                        while (stack.length) {
                            const id = stack.pop()!;
                            if (visited.has(id)) continue;
                            visited.add(id);
                            const rel = relative(root, id);
                            if (id !== component && (rel.endsWith('.vue') || isReact(rel)) && indexable(rel))
                                dependencies.add(rel);
                            if (id === observation?.file)
                                usage.relation =
                                    stack === deferred
                                        ? 'dynamic'
                                        : direct.has(id)
                                          ? 'direct'
                                          : 'indirect';
                            const info = this.getModuleInfo(id);
                            if (info) {
                                stack.push(...info.importedIds);
                                deferred.push(...info.dynamicallyImportedIds);
                            }
                        }
                    }
                    if (virtual?.has(component)) {
                        // Also check generated imports, which have no template edit step.
                        for (const id of this.getModuleInfo(component)?.importedIds ?? [])
                            inserted.add(id);
                    }
                    if (! inserted.size) return;
                    const pending = [...inserted];
                    const seen = new Set<string>();
                    while (pending.length) {
                        const id = pending.pop()!;
                        if (id === component)
                            throw Error('This component would create a circular import.');
                        if (seen.has(id)) continue;
                        seen.add(id);
                        const info = this.getModuleInfo(id);
                        if (info) pending.push(...info.importedIds);
                    }
                },
                load(id) {
                    if (virtual?.has(id)) return virtual.get(id);
                    if (id === style && buildStyle !== undefined) return buildStyle;
                    if (id !== entry) return;
                    if (exported) return [
                        'import {createElement} from "react"',
                        'import {createRoot} from "react-dom/client"',
                        style ? 'import ' + JSON.stringify(style) : '',
                        'import {' + exported.name + ' as Component} from ' + JSON.stringify(component),
                        boot,
                        'window.mountReact(Component,createElement,createRoot,' + JSON.stringify(exported.fields) + ')',
                    ].join('\n');
                    return [
                        'import * as Vue from "vue"',
                        style ? 'import ' + JSON.stringify(style) : '',
                        'import Component from ' + JSON.stringify(component),
                        boot,
                        project.setup
                            ? 'import configurePreview from ' + JSON.stringify(join(root, project.setup))
                            : '',
                        'mountPreview(()=>Component,"",' +
                            (project.setup ? 'configurePreview' : 'undefined') +
                            ', ' +
                            JSON.stringify(path) +
                            ')',
                    ].join('\n');
                },
            },
            ...(loaded.config.plugins || []),
        ],
        build: {
            write: false,
            emptyOutDir: false,
            copyPublicDir: false,
            minify: ! proposal && ! observation && ! virtual,
            cssMinify: false,
            sourcemap: false,
            lib: {
                entry,
                formats: ['iife'],
                name: 'CanvasPreview',
                fileName: 'preview',
                cssFileName: 'preview',
            },
            cssCodeSplit: false,
            manifest: false,
            rolldownOptions: { input: entry, output: { codeSplitting: false } },
        },
    }).catch((error) => {
        throw conflict ?? error;
    });
    const output = Array.isArray(built) ? built[0] : built;
    if (! output || ! ('output' in output)) throw Error('Expected one preview bundle.');
    const chunks = output.output.filter((c) => c.type === 'chunk');
    if (chunks.length !== 1 || chunks[0].facadeModuleId !== entry)
        throw Error('A project plugin changed the canvas entry or created extra JavaScript chunks.');
    const styles = output.output.filter((c) => c.type === 'asset' && c.fileName.endsWith('.css'));
    const sheet = styles.map((c) => (c.type === 'asset' ? String(c.source) : '')).join('\n');
    const tokens: Token[] = [];
    const compiled = postcss.parse(sheet);
    if (tailwind && original) verifyUtilities(compiled, original, requested);
    compiled.walkRules((rule) => {
        if (! rule.selectors.includes(':root')) return;
        for (const d of rule.nodes)
            if (d.type === 'decl' && /^--[a-zA-Z0-9_-]+$/.test(d.prop))
                tokens.push({ name: d.prop, value: d.value, path: '', line: 0 });
    });
    const colors: Record<string, string> = {};
    const names = new Set<string>();
    for (const token of tokens) {
        if (names.has(token.name)) {
            delete colors[token.name];
            continue;
        }
        names.add(token.name);
        const hex = resolveColor(token, tokens);
        if (hex) colors[token.name] = hex;
    }
    let theme: Theme | undefined;
    if (css && styleText !== undefined) {
        try {
            const editable = readTheme(styleText, true);
            const design: NonNullable<Theme['design']> = {};
            const usage = tokenUsage(compiled, references);
            const seen = new Set<string>();
            for (const { name, value } of tokens) {
                const kind = tokenKind(name);
                if (! kind || colors[name] || value.length > 240) continue;
                if (seen.has(name)) {
                    delete design[name];
                    continue;
                }
                seen.add(name);
                design[name] = { value, kind, usage: usage[name] ?? [] };
            }
            for (const [name, token] of Object.entries(editable)) {
                const found = colors[name] ?? design[name]?.value;
                if (! found || normalizedToken(token.value) !== normalizedToken(found))
                    delete editable[name];
            }
            theme = { path: css, version: hash(styleText), tokens: editable, design, usage };
        } catch {
            /* Custom syntax can still preview without token writeback. */
        }
    }
    return {
        theme: react ? undefined : theme,
        inputs: [...inputs.entries()].sort(([a], [b]) => a.localeCompare(b)),
        dependencies: [...dependencies].sort(),
        relation: usage.relation,
        diagnostics,
        js: chunks[0].code,
        css: sheet,
        colors,
        entry: original,
        version: original && hash(original.source),
    };
}

function fingerprint(preview: Awaited<ReturnType<typeof buildPreview>>) {
    return hash(JSON.stringify([preview.version, preview.js, preview.css]));
}
export async function reviewPreview(
    project: Project,
    path: string,
    version: string,
    edits: NestedValues,
    structure?: Structure,
    virtual?: Map<string, string>,
) {
    const file = await fileAt(project.root, path);
    const before = await readFile(file, 'utf8');
    if (hash(before) !== version)
        throw new SourceConflict('Source changed on disk. Refresh before reviewing.', before);
    const preview = await buildPreview(project, path, { before, edits, structure }, undefined, virtual);
    if (! preview.entry || preview.entry.source === before) throw Error('No source changes selected.');
    const current = await readFile(await fileAt(project.root, path), 'utf8');
    if (current !== before) throw new SourceConflict('Source changed during review.', current);
    return { ...preview, fingerprint: fingerprint(preview) };
}
export async function applyPreview(
    project: Project,
    path: string,
    version: string,
    edits: NestedValues,
    canWrite: () => boolean,
    structure?: Structure,
    reviewedBuild?: string,
) {
    if (
        ! path.endsWith('.vue') ||
        ! edits ||
        typeof edits !== 'object' ||
        (Array.isArray(edits) && edits.length > 0)
    )
        throw Error('Invalid prop edits.');
    if (createdComponents(structure).length)
        throw Error('Review the page and its new components together.');
    return reviewedWrite(project, path, version, canWrite, async (before) => {
        const preview = await buildPreview(project, path, { before, edits, structure });
        if (! preview.entry || preview.entry.source === before)
            throw Error('Unable to verify the updated Vue source.');
        if (reviewedBuild !== undefined && fingerprint(preview) !== reviewedBuild)
            throw new SourceConflict(
                'The compiled result changed since visual review. Refresh previews and review again.',
            );
        return { code: preview.entry.source, result: preview };
    });
}

export async function applyTheme(
    project: Project,
    path: string,
    version: string,
    edits: Record<string, string>,
    entries: { path: string; version: string }[],
    canWrite: () => boolean,
) {
    if (! project.css || path !== project.css)
        throw new SourceConflict('The connected stylesheet changed. Refresh previews.');
    if (! entries.length) throw Error('Reconnect a preview before applying colors.');
    return reviewedWrite(project, path, version, canWrite, async (before) => {
        const stylesheet = patchTheme(before, edits);
        const result: Awaited<ReturnType<typeof buildPreview>>[] = [];
        const verified = new Set<string>();
        for (const entry of entries) {
            const preview = await buildPreview(project, entry.path, { stylesheet });
            if (! entry.version || preview.version !== entry.version)
                throw new SourceConflict(
                    entry.path + ' changed on disk. Check your drafts before refreshing previews.',
                );
            for (const [name, value] of Object.entries(edits)) {
                const token = preview.colors[name] ?? preview.theme?.design?.[name]?.value;
                if (token === undefined) continue;
                if (normalizedToken(token) !== normalizedToken(value))
                    throw Error('The compiled color differs for ' + name + '.');
                verified.add(name);
            }
            result.push(preview);
        }
        if (verified.size !== Object.keys(edits).length)
            throw Error('Could not verify the selected colors in the rebuilt previews.');
        return { code: stylesheet, result };
    });
}

async function reviewedWrite<T>(
    project: Project,
    path: string,
    version: string,
    canWrite: () => boolean,
    prepare: (before: string) => Promise<{ code: string; result: T }>,
) {
    async function check() {
        if (! canWrite())
            throw new SourceConflict('Connection is read-only or changed. Reconnect before writing.');
        const file = await fileAt(project.root, path);
        const bytes = await readFile(file);
        if (createHash('sha256').update(bytes).digest('hex') !== version)
            throw new SourceConflict(
                'Source changed on disk. Your draft is intact. Download it before refreshing previews.',
                path.endsWith('.vue') ? bytes.toString('utf8') : undefined,
            );
        return { file, before: bytes.toString('utf8') };
    }
    const { file, before } = await check();
    if (hash(before) !== version) throw Error('Expected UTF-8 source.');
    const { code, result } = await prepare(before);
    const staging = file + '.' + randomUUID() + '.tmp';
    try {
        await writeFile(staging, code, { flag: 'wx', mode: 0o600 });
        await chmod(staging, (await lstat(file)).mode & 0o777);
        await check();
        await rename(staging, file);
    } finally {
        await rm(staging, { force: true });
    }
    return result;
}
