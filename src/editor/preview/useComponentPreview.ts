import { computed, type ComputedRef, type InjectionKey, provide, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { isHiddenKey, validStyle } from '../../core/elementStyle';
import { type Instance, type Layer, node, type Page } from '../../core/model';
import { classStyle } from '../../core/utilities';
import {
    type EntrySource,
    isIn,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../../frameworks/shared/nested';
import { signature } from '../../frameworks/shared/signature';
import { type ComponentFocus, mounted, openedPath } from '../componentFocus';
import { match } from './componentUsage';
import { childViews, openedBoxes, type Preview, previewFor } from './session';

import type { Canvas } from '../canvas/useCanvas';

interface SharedScope {
    owner: string;
    path: ComponentFocus[];
    definition: Layer;
}

interface ScopeController {
    active: ComputedRef<SharedScope | undefined>;
    toast: Canvas['toast'];
}

export const componentPreview: InjectionKey<ScopeController> = Symbol('componentPreview');

// Editing uses the definition's existing history projection. Rendering stays
// on the caller's page, including its responsive width, slots and live state.
export function useComponentPreview(canvas: Canvas): ComputedRef<Page> {
    const { t } = useI18n();
    const { focus, page, context, pick, selected, childId } = canvas;
    const scope = computed(() => {
        const current = focus.value;
        const definition = page.value.nodes[0];

        if (mounted(current) && definition?.source) {
            return { owner: current.owner, path: openedPath(current), definition };
        }

        return undefined;
    });
    provide(componentPreview, { active: scope, toast: canvas.toast });
    track(canvas, () => canvas.toast(t('reselectComponent')));

    watch(
        () => scope.value && openedBoxes.get(scope.value.definition.id),
        (box) => {
            const active = focus.value;
            const origin = active && canvas.measure(active.owner);

            if (box && origin) {
                active.x = origin.x + box.x;
                active.y = origin.y + box.y;
                active.w = box.w;
                active.h = box.h;
            }
        },
    );

    watch(
        () => scope.value && childViews.get(scope.value.definition.id),
        (children, previous) => {
            const active = scope.value;

            if (
                ! active ||
                ! children?.length ||
                previous?.length ||
                selected.value !== active.definition.id ||
                childId.value
            ) {
                return;
            }

            pick(active.definition.id, children[0].id);
        },
    );

    return computed(() => {
        const active = scope.value;
        const caller = context.value;

        if (! active || ! caller || ! node(caller, active.owner)) {
            return page.value;
        }

        return {
            ...caller,
            definitions: [...(page.value.definitions ?? []), active.definition],
            viteTokens: page.value.viteTokens,
        };
    });
}

function track(canvas: Canvas, onChange: () => void): void {
    const caller = computed(() => {
        const active = canvas.focus.value;
        const page = canvas.context.value;
        const source = mounted(active) && page && node(page, active.owner)?.source;

        return source ? previewFor(source) : undefined;
    });

    watch(caller, (current, previous) => {
        const active = canvas.focus.value;

        if (! mounted(active) || ! current || ! previous) {
            return;
        }

        const versions = new Map(current.watched);
        const path = openedPath(active);
        const [first] = path;
        const before = previous.entry;
        const after = current.entry;
        const unchanged = path.every(
            (item) => (versions.get(item.path) ?? item.version) === item.version,
        );

        if (before && after && unchanged) {
            const site =
                before.source === after.source ? first.site : match(before, after, first.site);

            if (site) {
                first.site = site;

                return;
            }
        }

        first.site = '';
        canvas.exitFocus();
        onChange();
    });
}

type Styles = Record<string, Record<string, string>>;

interface PreviewDrafts {
    compatible: Layer[];
    blocked: string[];
    // The styles that the page can show without a build, by the place of their layer in the code.
    styles: Styles;
}

interface Markers {
    version: string;
    ids: Record<string, string>;
}

// Marker ordinals belong to one compilation. Match the exact source sent to
// Vite, while keeping stable layer IDs in history and reviewed changes.
function addresses(
    entry: EntrySource,
    edits?: NestedValues,
    isShown: (site: Site) => boolean = () => true,
): Markers | undefined {
    let code = entry.source;

    if (edits && Object.keys(edits).length) {
        try {
            code = patchEntry(entry, edits).code;
        } catch {
            // Let the preview builder report invalid edits without attaching stale hits.
            return;
        }
    }

    const version = signature(code);
    const ids: Record<string, string> = {};

    for (const [index, site] of targets(entry).entries()) {
        if (isShown(site)) {
            ids[version + ':' + index] = site.id;
        }
    }

    return { version, ids };
}

interface LiveEdits {
    styles: Styles;
    nested: NestedValues;
}

// Project components expose their elements in the mounted preview. Keep text, props and a class
// that the page cannot show as a style on the usual source compilation path.
function liveStyles(entry: EntrySource, edits: NestedValues): LiveEdits {
    const nested = { ...edits };
    const inline: Styles = {};

    for (const site of entry.elements) {
        const { id } = site;

        if (! edits[id]) {
            continue;
        }

        nested[id] = { ...edits[id] };

        for (const [key, value] of Object.entries(edits[id])) {
            const style: [string, string] | undefined = validStyle(key, value)
                ? [key, value]
                : classStyle(entry, site, key, value);

            if (style) {
                inline[id] ??= {};
                inline[id][style[0]] = style[1];
            }

            // The text of an image and a hidden style do not change the picture of the page.
            if (style || key === 'alt' || isHiddenKey(key)) {
                delete nested[id][key];
            }
        }

        if (! Object.keys(nested[id]).length) {
            delete nested[id];
        }
    }

    const markers = addresses(entry, nested);
    const styles: Styles = {};

    if (! markers) {
        return { styles, nested: edits };
    }

    for (const [address, id] of Object.entries(markers.ids)) {
        if (inline[id]) {
            styles[address] = inline[id];
        }
    }

    return { styles, nested };
}

// Only hide incompatible drafts from this preview. History and Review keep
// the original edit, so restoring the file also restores the pending change.
export function filterDrafts(
    base: Preview | undefined,
    source: Instance,
    definitions: Layer[] = [],
): PreviewDrafts {
    const compatible: Layer[] = [];
    const blocked: string[] = [];
    const styles: Styles = {};

    if (! base?.dependencies?.length || ! definitions.length) {
        return { compatible, blocked, styles };
    }

    const versions = new Map(base.watched);

    for (const layer of definitions) {
        const draft = layer.source;

        if (
            ! draft ||
            draft.vite !== source.vite ||
            (! draft.structure && ! Object.keys(draft.nested ?? {}).length)
        ) {
            continue;
        }

        const path = draft.path.split('/').slice(1).join('/');

        if (! base.dependencies.includes(path)) {
            continue;
        }

        const version = versions.get(path);

        if (version && version !== layer.definitionVersion) {
            blocked.push(layer.name);
            continue;
        }

        const component = previewFor(draft);

        if (! version || ! component?.entry || component.version !== version || ! draft.nested) {
            compatible.push(layer);
            continue;
        }

        const live = liveStyles(component.entry, draft.nested);

        Object.assign(styles, live.styles);

        if (draft.structure || Object.keys(live.nested).length) {
            compatible.push({ ...layer, source: { ...draft, nested: live.nested } });
        }
    }

    return { compatible, blocked, styles };
}

interface ScopeRequest {
    path: string[];
    token: string;
    markers: Record<string, string>;
}

// The page finds an opened component by its layer on the page, and each deeper one by
// its place in the code of the component around it.
export function markers(scope: SharedScope, compiled: Layer[]): ScopeRequest | undefined {
    const [first, ...deeper] = scope.path;
    const path = [first.site];
    let around = definitionMarkers(first.saved, compiled);

    for (const { site, saved } of deeper) {
        const [template, repeat] = site.split(/~(.*)/s);
        const address = Object.entries(around?.ids ?? {}).find(([, id]) => id === template)?.[0];

        if (! address) {
            return;
        }

        path.push(address + (repeat ? '~' + repeat : ''));
        around = definitionMarkers(saved, compiled);
    }

    return around && { path, token: path.join(' ') + ':' + around.version, markers: around.ids };
}

function definitionMarkers(saved: Instance | undefined, compiled: Layer[]): Markers | undefined {
    const draft = compiled.find(
        ({ source }) => source?.path === saved?.path && source?.vite === saved?.vite,
    );
    const source = draft?.source ?? saved;
    const entry = source && previewFor(source)?.entry;

    return entry && addresses(entry, source.nested, (site) => isIn(entry, saved?.exportName, site));
}
