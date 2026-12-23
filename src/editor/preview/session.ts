import { ref, shallowReactive } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import { readTextHits } from '../../core/directText.ts';
import {
    computedColor,
    type ElementStyle,
    styleKeys,
    tokenLinks,
} from '../../core/elementStyle.ts';
import { type EntrySource, type Site, targets } from '../../frameworks/shared/nested.ts';

import type { Box, Instance } from '../../core/model';
import type { ChildView, Field, Picture, Preview } from '../../core/preview.ts';
import type { PropSchema } from '../../core/propShape.ts';

export type { ChildView, Field, Preview } from '../../core/preview.ts';

export function keyFor(source: Instance): string {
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
    entry: EntrySource | undefined,
    name: string,
    filled: boolean,
): string | undefined {
    const initial = entry?.slots?.[name];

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
function wrapperLabel(classes: unknown, site: Site): string | undefined {
    if (site.name !== 'div' || typeof classes !== 'string') {
        return;
    }

    const utilities = site.element?.classes?.fields.map((field) => field.current);

    return classes
        .slice(0, 512)
        .split(/\s+/)
        .find(
            (name) =>
                /^[a-zA-Z][\w-]{0,62}$/.test(name) &&
                ! layoutUtilities.has(name) &&
                ! /^[pm][trblxyse]?-/.test(name) &&
                ! utilityPrefixes.has(name.split('-')[0]) &&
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

// The address of a file can have percent signs that are not an encoding.
function plainText(name: string): string {
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}

export function readChildren(
    entry: EntrySource,
    items: unknown[],
    media?: Record<string, unknown>,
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

        if (! hit || (site.element?.forwarded && ! hit.style)) {
            return;
        }

        const { x, y, w: width, h: height } = hit;

        if (! [x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) {
            return;
        }

        const locked = site.attrs
            .filter((attribute) => attribute.locked)
            .map((attribute) => attribute.key);
        const written = site.attrs.map((attribute) => attribute.key);
        const fields = schemaFields(readFields(hit.fields), site.schema).filter(
            ({ key }) => ! locked.includes(key) && (! site.spread || written.includes(key)),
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
            classLabel: wrapperLabel(hit.classes, site),
            line: site.line,
            fields,
            locked,
            componentPath: site.componentPath,
            importName: site.importName,
            slot: site.slot,
        };

        if (site.element) {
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
                tag:
                    typeof hit.tag === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(hit.tag)
                        ? hit.tag
                        : undefined,
                ...(site.element.forwarded === 'leaf' && hit.floating === true
                    ? { floating: true }
                    : {}),
                spacing:
                    hit.spacing && Number.isFinite(hit.spacing) && hit.spacing > 0
                        ? hit.spacing
                        : undefined,
                utilities: site.element.classes?.fields.map((field) => {
                    const matches = field.media && media?.[field.media];

                    return {
                        ...field,
                        compiled: entry.compiled,
                        tokens: entry.tokens,
                        rootSize: hit.rootSize,
                        matches: typeof matches === 'boolean' ? matches : undefined,
                    };
                }),
                classStyles: site.element.classes?.classStyles,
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
// Clear is an explicit disconnect. Only remember that choice, never the compiled code.
const pauseKey = browserKey('previews.paused');
export const restorePaused = ref(false);
export const restoring = shallowReactive(new Set<string>());
export const restoreFailures = shallowReactive(new Map<string, string>());

// What the application around each layer reported.
export interface Application {
    // The reason that the application did not start.
    problem?: string;
    requests: { name: string; answered: boolean }[];
}

export const applications = shallowReactive(new Map<string, Application>());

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

export function activate(preview: Preview): void {
    const key = keyFor(preview.source);

    if (previews.get(key)?.document !== preview.document) {
        fields.delete(key);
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
        });
    }

    return result;
}

export async function connect(
    source: Instance,
    isPage: boolean,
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
            activate({ document, source, isPage, entry: bundle.entry, fontStyles: bundle.css });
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

export function rememberVariant(
    base: Preview,
    structure: NonNullable<Instance['structure']>,
    variant: Preview,
): void {
    variantsFor(base).set(JSON.stringify(structure), variant);
}
