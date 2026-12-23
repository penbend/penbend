import { computed, type ComputedRef, type InjectionKey, provide, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { isHiddenKey, validStyle } from '../../core/elementStyle';
import { type Instance, type Layer, node, type Page } from '../../core/model';
import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    targets,
} from '../../frameworks/shared/nested';
import { signature } from '../../frameworks/shared/signature';
import { mounted } from '../componentFocus';
import { match } from './componentUsage';
import { childViews, type Preview, previewFor } from './session';

import type { Canvas } from '../canvas/useCanvas';

interface SharedScope {
    owner: string;
    site: string;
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
            return { owner: current.owner, site: current.site, definition };
        }

        return undefined;
    });
    provide(componentPreview, { active: scope, toast: canvas.toast });
    track(canvas, () => canvas.toast(t('reselectComponent')));

    watch(
        () => scope.value && childViews.get(scope.value.owner),
        (children) => {
            const active = focus.value;
            const use = children?.find((child) => child.id === active?.site);

            if (! mounted(active) || ! use) {
                return;
            }

            const origin = canvas.measure(active.owner);

            if (origin) {
                active.x = origin.x + use.x;
                active.y = origin.y + use.y;
                active.w = use.w;
                active.h = use.h;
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

        const version = current.watched?.find(([path]) => path === active.path)?.[1];
        const before = previous.entry;
        const after = current.entry;

        if (before && after && (! version || version === active.version)) {
            const site =
                before.source === after.source ? active.site : match(before, after, active.site);

            if (site) {
                active.site = site;

                return;
            }
        }

        active.site = '';
        canvas.exitFocus();
        onChange();
    });
}

type Styles = Record<string, Record<string, string>>;

interface PreviewDrafts {
    compatible: Layer[];
    blocked: string[];
    styles: Record<string, Styles>;
}

interface Markers {
    version: string;
    ids: Record<string, string>;
}

// Marker ordinals belong to one compilation. Match the exact source sent to
// Vite, while keeping stable layer IDs in history and reviewed changes.
function addresses(entry: EntrySource, edits?: NestedValues): Markers | undefined {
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
        ids[version + ':' + index] = site.id;
    }

    return { version, ids };
}

interface LiveEdits {
    styles: Styles;
    nested: NestedValues;
}

// Direct imports expose native elements in the mounted preview. Keep classes,
// text, props and forwarded bindings on the usual source compilation path.
function liveStyles(entry: EntrySource, edits: NestedValues): LiveEdits {
    const nested = { ...edits };
    const inline: Styles = {};

    for (const { id, element } of entry.elements) {
        if (! edits[id] || element?.forwarded) {
            continue;
        }

        nested[id] = { ...edits[id] };

        for (const [key, value] of Object.entries(edits[id])) {
            if (validStyle(key, value)) {
                inline[id] ??= {};
                inline[id][key] = value;
            }

            // The text of an image and a hidden style do not change the picture of the page.
            if (validStyle(key, value) || key === 'alt' || isHiddenKey(key)) {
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
    const styles: Record<string, Styles> = {};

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

        const uses = base.entry?.sites.filter((site) => site.componentPath === path);
        const component = previewFor(draft);

        if (
            ! version ||
            ! uses?.length ||
            ! component?.entry ||
            component.version !== version ||
            ! draft.nested
        ) {
            compatible.push(layer);
            continue;
        }

        const live = liveStyles(component.entry, draft.nested);

        if (Object.keys(live.styles).length) {
            for (const use of uses) {
                styles[use.id] = live.styles;
            }
        }

        if (draft.structure || Object.keys(live.nested).length) {
            compatible.push({ ...layer, source: { ...draft, nested: live.nested } });
        }
    }

    return { compatible, blocked, styles };
}

interface ScopeRequest {
    site: string;
    token: string;
    markers: Record<string, string>;
}

export function markers(scope: SharedScope, compiled: Layer[]): ScopeRequest | undefined {
    const source = scope.definition.source;
    const entry = source && previewFor(source)?.entry;

    if (! source || ! entry) {
        return;
    }

    const edits = compiled.find((layer) => layer.id === scope.definition.id)?.source?.nested;
    const map = addresses(entry, edits);

    if (map) {
        return { site: scope.site, token: scope.site + ':' + map.version, markers: map.ids };
    }
}
