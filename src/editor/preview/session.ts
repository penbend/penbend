import { ref, shallowReactive } from 'vue';

import { browserKey } from '../../core/browserStorage.ts';
import { readTextHits, type TextHit } from '../../core/directText.ts';
import { computedColor, type ElementStyle, styleKeys, tokenLinks } from '../../core/elementStyle.ts';
import { type EntrySource, targets } from '../../frameworks/vue/nested.ts';

import type { Box, Instance, PropValue } from '../../core/model';
import type { Theme } from '../../core/theme.ts';
import type { Utility } from '../../core/utilities.ts';

export type Field = {
    key: string
    kind: 'string' | 'boolean' | 'number'
    options?: string[]
    initial?: PropValue
    required: boolean
}
export const keyFor = (source: Instance) =>
    (source.vite
        ? 'vite:' + source.vite + ':'
        : source.github
          ? 'github:' +
            (source.github.repositoryId ? source.github.repositoryId + ':' : '') +
            source.github.repo +
            ':' +
            source.github.sha +
            ':'
          : source.sample
            ? 'sample:'
            : 'folder:') + source.path;
export type Preview = {
    dependencies?: string[]
    diagnostics?: { aliases: string[]; plugins: string[]; tailwind: boolean }
    theme?: Theme
    writable?: boolean
    version?: string
    entry?: EntrySource
    document: string
    source: Instance
    isPage: boolean
    colors?: Record<string, string>
}
// A slot with child layers replaces the Vue fallback.
export function slotInitial(entry: EntrySource | undefined, name: string, filled: boolean) {
    const initial = entry?.slots?.[name];
    if (initial === undefined) return;
    return filled ? '' : initial;
}
export type ChildView = Box & {
    slotLabel?: string
    parentId?: string
    level: number
    slot?: string
    texts: TextHit[]
    element?: {
        spacing?: number
        utilities?: Utility[]
        style: ElementStyle
        links: ElementStyle
        depth: number
        label: string
    }
    componentPath?: string
    id: string
    name: string
    line: number
    fields: Field[]
    locked: string[]
}
export type SlotBox = Box & { color?: string }
export const slotPositions = shallowReactive(new Map<string, Record<string, SlotBox>>());
export const componentHeights = shallowReactive(new Map<string, number>());
export const inlineWidths = shallowReactive(new Map<string, number>());
export const horizontalOverflow = shallowReactive(new Set<string>());
export const childViews = shallowReactive(new Map<string, ChildView[]>());
export function readChildren(
    entry: EntrySource,
    items: unknown[],
    media?: Record<string, unknown>,
): ChildView[] {
    const result: ChildView[] = [];
    const hits = new Map<
        string,
        Box & {
            spacing?: number
            fields?: unknown
            style?: Record<string, unknown>
            label?: unknown
            texts?: unknown
        }
    >();
    for (const item of items)
        if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string')
            hits.set(item.id, item as Box & { id: string });
    const visibleParent = new Map<string, ChildView | undefined>();
    for (const site of targets(entry)) {
        const parent = site.selectionParent ? visibleParent.get(site.selectionParent) : undefined;
        visibleParent.set(site.id, parent);
        const hit = hits.get(site.id);
        if (! hit || (site.element?.forwarded && ! hit.style)) continue;
        const { x, y, w, h } = hit;
        if (! [x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
        const locked = site.attrs.filter((a) => a.locked).map((a) => a.key);
        const fields = readFields(hit.fields).filter((f) => ! locked.includes(f.key));
        const view: ChildView = {
            ...(site.slotText && typeof hit.label === 'string'
                ? { slotLabel: hit.label.slice(0, 44) }
                : {}),
            parentId: parent?.id,
            level: parent ? parent.level + 1 : 0,
            texts: readTextHits(site, hit.texts),
            x,
            y,
            w,
            h,
            id: site.id,
            name: site.name,
            line: site.line,
            fields,
            locked,
            componentPath: site.componentPath,
            slot: site.slot,
        };
        if (site.element) {
            const style: ElementStyle = {};
            for (const key of styleKeys) {
                const value = hit.style?.[key];
                if (
                    typeof value === 'string' &&
                    value.length <= (key === 'grid-template-columns' ? 256 : 80)
                )
                    style[key] =
                        key === 'color' || key === 'background-color' ? computedColor(value) : value;
            }
            view.element = {
                spacing:
                    hit.spacing && Number.isFinite(hit.spacing) && hit.spacing > 0
                        ? hit.spacing
                        : undefined,
                utilities: site.element.classes?.fields.map((field) => {
                    const matches = field.media && media?.[field.media];
                    return typeof matches === 'boolean' ? { ...field, matches } : field;
                }),
                style,
                links: tokenLinks(site.element.style?.value ?? ''),
                depth: site.element.depth,
                label: typeof hit.label === 'string' ? hit.label.slice(0, 44) : '',
            };
        }
        visibleParent.set(site.id, view);
        result.push(view);
    }
    return result;
}
export const previews = shallowReactive(new Map<string, Preview>());
export const fields = shallowReactive(new Map<string, Field[]>());
// Clear is an explicit disconnect. Only remember that choice, never the compiled code.
const pauseKey = browserKey('previews.paused');
export const restorePaused = ref(false);
export const restoring = shallowReactive(new Set<string>());
export const restoreFailures = shallowReactive(new Map<string, string>());
try {
    restorePaused.value = sessionStorage.getItem(pauseKey) === '1';
} catch {
    // Storage is optional in private browsing.
}
function pauseRestore(paused: boolean) {
    restorePaused.value = paused;
    try {
        if (paused) sessionStorage.setItem(pauseKey, '1');
        else sessionStorage.removeItem(pauseKey);
    } catch {
        // Keep the in-memory choice until reload.
    }
}
export function activate(preview: Preview) {
    const key = keyFor(preview.source);
    if (previews.get(key)?.document !== preview.document) fields.delete(key);
    previews.set(key, preview);
    restoreFailures.delete(key);
    if (restorePaused.value) pauseRestore(false);
}
export function disconnect() {
    pauseRestore(true);
    previews.clear();
    fields.clear();
}
export function readFields(value: unknown): Field[] {
    if (! Array.isArray(value)) return [];
    const result: Field[] = [];
    for (const f of value.slice(0, 100)) {
        if (
            typeof f?.key !== 'string' ||
            ! /^[a-zA-Z][\w-]{0,80}$/.test(f.key) ||
            f.key in Object.prototype ||
            /^(?:on[A-Z]|key$|ref$|innerHTML$|textContent$)/.test(f.key) ||
            ! ['string', 'number', 'boolean'].includes(f.kind)
        )
            continue;
        const initial = typeof f.initial === f.kind ? f.initial : undefined;
        const options =
            f.kind === 'string' &&
            Array.isArray(f.options) &&
            f.options.length > 0 &&
            f.options.length <= 40 &&
            f.options.every((s: unknown) => typeof s === 'string' && s.length <= 60)
                ? f.options
                : undefined;
        result.push({
            key: f.key,
            kind: f.kind,
            initial,
            required: !! f.required,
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
) {
    const [{ bundlePreview, previewDocument }, { default: runtime }, { default: boot }] =
        await Promise.all([
            import('./compile'),
            import('vue/dist/vue.runtime.global.prod.js?raw'),
            import('../../frameworks/vue/boot.js?raw'),
        ]);
    const bundle = await bundlePreview(source.path, read, true);
    if (active()) {
        const document = previewDocument(bundle, runtime, boot);
        activate({ document, source, isPage, entry: bundle.entry });
    }
}

// A project entry can have many independent canvas variants. Compiled templates
// are transient and are invalidated with their original preview on refresh.
const variants = new WeakMap<Preview, Map<string, Preview>>();
function variantsFor(base: Preview) {
    let map = variants.get(base);
    if (! map) {
        map = shallowReactive(new Map<string, Preview>());
        variants.set(base, map);
    }
    return map;
}
export function previewFor(source: Instance) {
    const base = previews.get(keyFor(source));
    return base && source.structure ? variantsFor(base).get(JSON.stringify(source.structure)) : base;
}
export function rememberVariant(
    base: Preview,
    structure: NonNullable<Instance['structure']>,
    variant: Preview,
) {
    variantsFor(base).set(JSON.stringify(structure), variant);
}
