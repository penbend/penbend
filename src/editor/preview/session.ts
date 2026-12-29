import { ref, shallowReactive } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import { readTextHits } from '../../core/directText.ts';
import {
    computedColor,
    type ElementStyle,
    styleKeys,
    tokenLinks,
} from '../../core/elementStyle.ts';
import { elementClasses, previewClasses, withoutDrafts } from '../../core/utilities.ts';
import {
    componentIn,
    type ComponentInputs,
    type EntrySource,
    type NestedValues,
    type Site,
    targets,
} from '../../frameworks/shared/nested.ts';

import type { Box, Instance } from '../../core/model';
import type { ChildView, Field, Picture, Preview } from '../../core/preview.ts';
import type { PropSchema } from '../../core/propShape.ts';

export type { ChildView, Field, Preview } from '../../core/preview.ts';

// One preview. A shared component looks different in each application of its project.
export function keyFor(source: Instance): string {
    return fileKey(source) + (source.vite && source.app ? '@' + source.app : '');
}

// One source file. A review changes it for all applications that show it.
export function fileKey(source: Instance): string {
    if (source.vite) {
        return 'vite:' + source.vite + ':' + source.path;
    }

    if (source.github) {
        const { repositoryId, repo, sha } = source.github;
        const prefix = repositoryId ? repositoryId + ':' : '';

        return 'github:' + prefix + repo + ':' + sha + ':' + source.path;
    }

    return (source.sample ? 'sample:' : 'folder:') + source.path;
}

// A slot with child layers replaces the Vue fallback.
export function slotInitial(
    inputs: ComponentInputs | undefined,
    name: string,
    filled: boolean,
): string | undefined {
    const initial = inputs?.slots?.[name];

    if (initial === undefined) {
        return;
    }

    return filled ? '' : initial;
}

export type SlotBox = Box & { color?: string };

export const slotPositions = shallowReactive(new Map<string, Record<string, SlotBox>>());
export const componentHeights = shallowReactive(new Map<string, number>());
export const inlineWidths = shallowReactive(new Map<string, number>());
export const horizontalOverflow = shallowReactive(new Set<string>());
export const childViews = shallowReactive(new Map<string, ChildView[]>());

const colorKeys = new Set(['color', 'background-color', 'border-color', 'outline-color']);
const longValues = new Set([
    'grid-template-columns',
    'box-shadow',
    'filter',
    'background-image',
    'border-color',
    'font-family',
]);
const layoutUtilities = new Set(
    [
        'flex grid block inline hidden relative absolute sticky static fixed contents container group peer',
        'grow shrink truncate isolate visible invisible collapse table transform transition resize filter',
        'uppercase lowercase capitalize italic underline overline antialiased outline',
    ]
        .join(' ')
        .split(' '),
);
const utilityPrefixes = new Set(
    [
        'w h bg text border rounded shadow gap space flex grid items justify self col row overflow font',
        'ring transition cursor object inset aspect leading tracking z opacity min max size place content',
        'align divide box pointer whitespace select top left bottom right',
    ]
        .join(' ')
        .split(' '),
);

// Keep source tag names intact for editing. Prefer a descriptive class over a
// generic wrapper name, excluding utility classes and generated scope tokens.
function layerTitle(
    classes: unknown,
    tag: string | undefined,
    site: Site,
    utilities?: string[],
): string | undefined {
    const isVariable = /^[A-Z]/.test(site.name) && site.element && ! site.element.forwarded;

    // The code chooses the element of a dynamic tag.
    if (site.name === 'component' || isVariable) {
        return tag;
    }

    if (site.name !== 'div' || typeof classes !== 'string') {
        return;
    }

    return classes
        .slice(0, 512)
        .split(/\s+/)
        .find(
            (name) =>
                /^[a-zA-Z][\w-]{0,62}$/.test(name) &&
                ! layoutUtilities.has(name) &&
                ! /^[pm][trblxyse]?-/.test(name) &&
                ! utilityPrefixes.has(name.split('-')[0]) &&
                ! /-\d+$/.test(name) &&
                ! utilities?.includes(name),
        );
}

function readPicture(
    { element }: Site,
    shown: { url?: unknown; w?: unknown; h?: unknown } = {},
): Picture {
    const { url, w, h } = shown;
    const address = element?.image?.address ?? (typeof url === 'string' ? url : '');
    const name = address.startsWith('data:') ? '' : address.split(/[?#]/)[0].split('/').at(-1);

    return {
        name: name ? plainText(name) : 'img',
        url: typeof url === 'string' && url.length <= 100_000 ? url : undefined,
        natural:
            typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0 ? { w, h } : undefined,
        alt: element?.alt?.value,
        fixedAlt: ! element?.alt,
    };
}

// Each part of the editor shows the same name for a layer.
export function layerName({ title, name }: Pick<ChildView, 'title' | 'name'>): string {
    return title ?? name;
}

// The address of a file can have percent signs that are not an encoding.
function plainText(name: string): string {
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}

// A finite rectangle from the page, or nothing.
export function readBox(value: unknown): Box | undefined {
    const { x, y, w, h } = (value ?? {}) as Box;

    return [x, y, w, h].every(Number.isFinite) ? { x, y, w, h } : undefined;
}

// The styles of a component belong to the layers in its own file. A wrapper keeps them on its tag
// only if the code or the design already has some there.
function hasStyles(site: Site, isMeasured: boolean, edits: NestedValues): boolean {
    const { element, componentPath, id } = site;

    if (! element?.forwarded) {
        return !! element;
    }

    // Without attribute fallthrough, a style on the tag has no effect.
    if (! isMeasured || element.forwarded === 'leaf' || ! componentPath) {
        return isMeasured;
    }

    const { places = [], isDynamic } = element.classes ?? {};

    return !! (element.style?.value || isDynamic || places[0]?.value || edits[id]);
}

// A spread can set each prop that the tag does not write itself. The props of a wrapper have no
// editor on this tag at all.
function lockedProps(site: Site, fields: Field[]): string[] {
    const locked = site.attrs
        .filter((attribute) => attribute.locked)
        .map((attribute) => attribute.key);

    if (! site.spread && ! site.element) {
        return locked;
    }

    const written = new Set(site.attrs.map((attribute) => attribute.key));
    const names = new Set([
        ...fields.map((field) => field.key),
        ...Object.keys(site.schema ?? {}).filter((name) => name !== 'children'),
    ]);

    return [...locked, ...[...names].filter((name) => ! written.has(name))];
}

export function readChildren(
    entry: EntrySource,
    items: unknown[],
    media?: Record<string, unknown>,
    edits: NestedValues = {},
): ChildView[] {
    const result: ChildView[] = [];
    const rows = new Map<string, string[]>();
    const hits = new Map<
        string,
        Box & {
            tag?: unknown;
            floating?: unknown;
            classes?: unknown;
            spacing?: number;
            rootSize?: number;
            fields?: unknown;
            style?: Record<string, unknown>;
            label?: unknown;
            fixedText?: unknown;
            texts?: unknown;
            picture?: { url?: unknown; w?: unknown; h?: unknown };
        }
    >();

    for (const item of items) {
        if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
            const separator = item.id.indexOf('~');

            if (separator > 0 && ! hits.has(item.id)) {
                const template = item.id.slice(0, separator);
                const ids = rows.get(template) ?? [];
                ids.push(item.id);
                rows.set(template, ids);
            }

            hits.set(item.id, item as Box & { id: string });
        }
    }

    const drafts = previewClasses(entry, edits);
    const visibleParent = new Map<string, ChildView | undefined>();

    const ordered = targets(entry);
    const templates = new Map(ordered.map((site) => [site.id, site]));

    for (const site of ordered) {
        if (site.repeated) {
            for (const id of rows.get(site.id) ?? []) {
                append(site, id);
            }
        } else {
            append(site, site.id);
        }
    }

    function append(site: Site, id: string): void {
        let parentId = site.selectionParent;

        if (parentId && templates.get(parentId)?.repeated) {
            parentId += id.slice(site.id.length);
        }

        const parent = parentId ? visibleParent.get(parentId) : undefined;
        visibleParent.set(id, parent);
        const hit = hits.get(id);

        const { componentPath, element } = site;
        const isUnknown = !! element?.forwarded && ! componentPath && ! hit?.style;

        // The layers inside an unknown wrapper have their own rows.
        if (! hit || (isUnknown && element.forwarded === 'container')) {
            return;
        }

        const { x, y, w: width, h: height } = hit;

        if (! [x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) {
            return;
        }

        const reported = site.element && ! site.componentPath ? [] : readFields(hit.fields);
        const known = schemaFields(
            reported.filter((field) => ! field.untyped),
            site.schema,
        );
        // The current value is still useful when the type of the prop is not clear.
        const unclear = reported.filter(({ key }) => ! known.some((field) => field.key === key));
        const locked = lockedProps(site, [...known, ...unclear]);
        const tag =
            typeof hit.tag === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(hit.tag)
                ? hit.tag
                : undefined;
        const classes =
            element &&
            elementClasses(
                entry.utilities,
                element,
                typeof hit.classes === 'string'
                    ? withoutDrafts(hit.classes.slice(0, 4000), drafts[site.id])
                    : undefined,
            );
        const view: ChildView = {
            ...(site.repeated ? { repeated: true } : {}),
            ...(! site.element && typeof hit.label === 'string' && hit.label
                ? { slotLabel: hit.label.slice(0, 44) }
                : {}),
            parentId: parent?.id,
            level: parent ? parent.level + 1 : 0,
            start: site.start,
            texts: readTextHits(site, hit.texts),
            x,
            y,
            w: width,
            h: height,
            id,
            name: site.name,
            title: layerTitle(hit.classes, tag, site, classes?.names),
            ...(isUnknown ? { origin: element.origin } : {}),
            line: site.line,
            fields: known.filter((field) => ! locked.includes(field.key)),
            controlled: [...known, ...unclear].filter((field) => locked.includes(field.key)),
            locked,
            componentPath: site.componentPath,
            importName: site.importName,
            slot: site.slot,
        };

        if (site.element && hasStyles(site, !! hit.style, edits)) {
            const style: ElementStyle = {};

            for (const key of styleKeys) {
                const value = hit.style?.[key];

                if (
                    typeof value === 'string' &&
                    value.length <= (longValues.has(key) ? 1000 : 80)
                ) {
                    style[key] = colorKeys.has(key) ? computedColor(value) : value;
                }
            }

            view.element = {
                tag,
                ...(site.element.forwarded === 'leaf' && hit.floating === true
                    ? { floating: true }
                    : {}),
                spacing:
                    hit.spacing && Number.isFinite(hit.spacing) && hit.spacing > 0
                        ? hit.spacing
                        : undefined,
                utilities: classes?.fields.map((field) => {
                    const matches = field.media && media?.[field.media];

                    return {
                        ...field,
                        rootSize: hit.rootSize,
                        matches: typeof matches === 'boolean' ? matches : undefined,
                    };
                }),
                classStyles: classes?.classStyles,
                unplaced: classes?.unplaced,
                style,
                picture: hit.tag === 'img' ? readPicture(site, hit.picture) : undefined,
                links: tokenLinks(site.element.style?.value ?? ''),
                depth: site.element.depth,
                label: typeof hit.label === 'string' ? hit.label.slice(0, 44) : '',
                fixedText: hit.fixedText === true,
            };
        }

        visibleParent.set(id, view);
        result.push(view);
    }

    return result;
}

export interface SourceChange {
    base: Preview;
    files: string[];
    revision: string;
    failure?: boolean;
}

export const sourceChanges = shallowReactive(new Map<string, SourceChange>());
export const previews = shallowReactive(new Map<string, Preview>());
export const fields = shallowReactive(new Map<string, Field[]>());
// The place of each opened component on its page.
export const openedBoxes = shallowReactive(new Map<string, Box>());
// Clear is an explicit disconnect. Only remember that choice, never the compiled code.
const pauseKey = browserKey('previews.paused');
export const restorePaused = ref(false);
export const restoring = shallowReactive(new Set<string>());
export const restoreFailures = shallowReactive(new Map<string, string>());
// The previews that a changed application replaces.
export const refreshing = shallowReactive(new Set<string>());

// What the application around each layer reported.
export interface Application {
    // The reason that the application did not start.
    problem?: string;
    // What the preview has no real value for, such as a plugin of the application.
    imitated?: string[];
    // The reasons that parts of the preview are empty.
    failures?: string[];
    // The reason that the layer shows an error.
    error?: string;
    requests: { name: string; answered: boolean }[];
}

export const applications = shallowReactive(new Map<string, Application>());

// Everything that went wrong in the previews of this page.
export function previewErrors(): string[] {
    const reported = Array.from(applications.values()).flatMap(
        ({ error, failures = [], problem }) => [error, ...failures, problem],
    );

    return [...restoreFailures.values(), ...reported].filter((reason) => reason !== undefined);
}

export function readRequests(items: unknown): Application['requests'] {
    return (Array.isArray(items) ? items : [])
        .slice(0, 60)
        .flatMap((item) =>
            typeof item?.name === 'string' && item.name.length <= 512
                ? { name: item.name, answered: item.answered === true }
                : [],
        );
}

// Layers whose preview, with the edits of the design, is not on screen yet.
export const pendingViews = shallowReactive(new Set<string>());

try {
    restorePaused.value = sessionStorage.getItem(pauseKey) === '1';
} catch {
    // Storage is optional in private browsing.
}

function pauseRestore(paused: boolean): void {
    restorePaused.value = paused;

    try {
        if (paused) {
            sessionStorage.setItem(pauseKey, '1');
        } else {
            sessionStorage.removeItem(pauseKey);
        }
    } catch {
        // Keep the in-memory choice until reload.
    }
}

// The props of one component. A file can hold more components.
export function fieldsKey(source: Instance): string {
    return keyFor(source) + '#' + (source.exportName ?? '');
}

export function activate(preview: Preview): void {
    const key = keyFor(preview.source);
    const previous = previews.get(key);

    // The complete preview has the same structure, so it keeps the drafts of the outline.
    if (previous?.outline && previous.version === preview.version) {
        variants.set(preview, variantsFor(previous));
    }

    if (previous?.document !== preview.document) {
        for (const name of fields.keys()) {
            if (name.startsWith(key + '#')) {
                fields.delete(name);
            }
        }
    }

    sourceChanges.delete(key);
    previews.set(key, preview);
    restoreFailures.delete(key);

    if (restorePaused.value) {
        pauseRestore(false);
    }
}

export function disconnect(): void {
    pauseRestore(true);
    sourceChanges.clear();
    previews.clear();
    fields.clear();
}

export function schemaFields(runtime: Field[], schema?: PropSchema): Field[] {
    const merged = new Map(runtime.map((field) => [field.key, field]));

    for (const [key, field] of Object.entries(schema ?? {})) {
        if (field.kind !== 'string' && field.kind !== 'number' && field.kind !== 'boolean') {
            merged.delete(key);

            continue;
        }

        const current = merged.get(key);
        merged.set(key, {
            key,
            kind: field.kind,
            required: field.required,
            initial: current?.initial ?? field.initial,
            options: field.options ?? current?.options,
            ...(current?.isDefault ? { isDefault: true } : {}),
        });
    }

    return [...merged.values()];
}

export function readFields(value: unknown): Field[] {
    if (! Array.isArray(value)) {
        return [];
    }

    const result: Field[] = [];

    for (const field of value.slice(0, 100)) {
        if (
            typeof field?.key !== 'string' ||
            ! /^[a-zA-Z][\w-]{0,80}$/.test(field.key) ||
            field.key in Object.prototype ||
            /^(?:on[A-Z]|key$|ref$|innerHTML$|textContent$)/.test(field.key) ||
            ! ['string', 'number', 'boolean'].includes(field.kind)
        ) {
            continue;
        }

        const initial = typeof field.initial === field.kind ? field.initial : undefined;
        const options =
            field.kind === 'string' &&
            Array.isArray(field.options) &&
            field.options.length > 0 &&
            field.options.length <= 40 &&
            field.options.every(
                (option: unknown) => typeof option === 'string' && option.length <= 60,
            )
                ? field.options
                : undefined;
        result.push({
            key: field.key,
            kind: field.kind,
            initial,
            required: !! field.required,
            ...(options ? { options } : {}),
            ...(field.untyped === true ? { untyped: true } : {}),
            ...(field.isDefault === true ? { isDefault: true } : {}),
        });
    }

    return result;
}

export async function connect(
    source: Instance,
    read: (path: string) => Promise<string>,
    active: () => boolean,
): Promise<void> {
    const [{ bundlePreview }, { browserDocument }] = await Promise.all([
        import('./compile.ts'),
        import('./browser.ts'),
    ]);
    const bundle = await bundlePreview(source.path, read, true);

    if (active()) {
        const document = await browserDocument(bundle);

        if (active()) {
            activate({
                document,
                source,
                entry: bundle.entry,
                fontStyles: bundle.css,
                patchOnly: true,
            });
        }
    }
}

// A project entry can have many independent canvas variants. Compiled templates
// are transient and are invalidated with their original preview on refresh.
const variants = new WeakMap<Preview, Map<string, Preview>>();

function variantsFor(base: Preview): Map<string, Preview> {
    let map = variants.get(base);

    if (! map) {
        map = shallowReactive(new Map<string, Preview>());
        variants.set(base, map);
    }

    return map;
}

export function previewFor(source: Instance): Preview | undefined {
    const base = previews.get(keyFor(source));

    return base && source.structure
        ? variantsFor(base).get(JSON.stringify(source.structure))
        : base;
}

export function inputsOf(source: Instance): ComponentInputs | undefined {
    const entry = previewFor(source)?.entry;

    return entry && componentIn(entry, source.exportName);
}

// Use the complete preview, if the file did not change in the meantime.
export function completeOutline(outline: Preview, preview: Preview): void {
    if (previews.get(keyFor(outline.source)) === outline && preview.version === outline.version) {
        activate(preview);
    }
}

// Only Tailwind makes the styles from the classes.
export function needsStyles({ outline, diagnostics }: Preview): boolean {
    return outline === 'layers' && !! diagnostics?.tailwind;
}

// The preview of a component, if it has a document to show.
export function builtPreview(source: Instance): Preview | undefined {
    const preview = previews.get(keyFor(source));

    return preview?.outline ? undefined : preview;
}

export function rememberVariant(
    base: Preview,
    structure: NonNullable<Instance['structure']>,
    variant: Preview,
): void {
    variantsFor(base).set(JSON.stringify(structure), variant);
}
