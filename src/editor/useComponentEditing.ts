import { computed, type ComputedRef, type Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { componentFolders, creationName } from '../core/creation';
import { copy, node, type Variant } from '../core/model';
import { errorMessage } from '../core/utilities';
import { type NestedValues, type Site, targets } from '../frameworks/shared/nested';
import {
    componentKey,
    createdComponents,
    drawnComponents,
    type Step,
} from '../frameworks/shared/structure';
import { markupText } from '../frameworks/shared/texts';
import { definition, definitionsIn, editable, shownContent } from './componentFocus';
import {
    activate,
    builtPreview,
    type ChildView,
    childViews,
    type Field,
    fields,
    fieldsKey,
    keyFor,
    needsStyles,
    pendingViews,
    previewFor,
    previews,
} from './preview/session';
import {
    buildVariant,
    localCatalog,
    openOutline,
    prepareOutlines,
    renderVite,
    styleOutline,
} from './preview/vite';

import type { Canvas } from './canvas/useCanvas';
import type { useProjectFiles } from './sidebar/useProjectFiles';
import type { useTemplateEditing } from './useTemplateEditing';

interface Extraction {
    folder: string;
    name: string;
    extension: string;
    details: string[];
    edits: NestedValues;
    id: string;
}

interface ComponentEditing {
    commands: {
        canExplore(): boolean;
        explore(): void;
        canExtract(): boolean;
        extract(): void;
    };
    opening: Ref<boolean>;
    extracted: ComputedRef<Step | undefined>;
    draftComponent: ComputedRef<ReturnType<typeof drawnComponents>[number] | undefined>;
    variantFields: ComputedRef<Field[]>;
    availablePresets: ComputedRef<Variant[] | undefined>;
    extractInfo: ComputedRef<Extraction | undefined>;
    edit(): Promise<void>;
    open(): Promise<void>;
    extract(name: string): void;
    saveVariants(variants: Variant[]): void;
    promote(variant: Variant): Promise<void>;
}

function extractionDetails(sites: Site[]): string[] {
    const details = new Set(
        sites.flatMap((site) => site.texts?.flatMap((text) => text.prop ?? []) ?? []),
    );

    for (const site of sites) {
        if (! site.element || ! markupText(site)) {
            continue;
        }

        let stem = 'label';

        if (/^h[1-6]$/.test(site.name)) {
            stem = 'title';
        } else if (site.name === 'p') {
            stem = 'description';
        }

        let key = stem;

        for (let suffix = 2; details.has(key); suffix++) {
            key = stem + suffix;
        }

        details.add(key);
    }

    return [...details];
}

export function useComponentEditing(
    canvas: Canvas,
    editing: ReturnType<typeof useTemplateEditing>,
    child: ComputedRef<ChildView | undefined>,
    openTab: (name: string) => void,
    insertVue: ReturnType<typeof useProjectFiles>['insertVue'],
): ComponentEditing {
    const { t } = useI18n();
    const {
        layer,
        selected,
        h: history,
        focus,
        box,
        childId,
        pick,
        fit,
        toast,
        enterFocus,
        change,
        modal,
        page,
        context,
        multiple,
    } = canvas;
    const { busy, site, options: destinations, failure, run } = editing;

    const opening = ref(false);
    // Hidden definitions have no mounted LiveView to rebuild their template drafts.

    watch(
        () => [history.value.current.definitions, ...previews.values()],
        () => {
            for (const layer of history.value.current.definitions ?? []) {
                const source = layer.source;

                if (! source?.vite || ! source.structure || previewFor(source)) {
                    continue;
                }

                const base = previews.get(keyFor(source));

                if (base) {
                    void buildVariant(base, source.structure, base.outline).catch(() =>
                        toast(t('reconnectFailed', { name: layer.name })),
                    );
                }
            }
        },
        { immediate: true },
    );

    // The tools for classes need to know what each class does. Read that after the component opens.
    const outlined = computed(() => {
        if (pendingViews.size || opening.value || busy.value) {
            return;
        }

        const drafts = (history.value.current.definitions ?? []).flatMap(({ source }) =>
            source?.structure ? [source] : [],
        );

        return (
            Array.from(previews.values()).find(needsStyles) ??
            drafts.map(previewFor).find((preview) => preview && needsStyles(preview))
        );
    });
    watch(
        outlined,
        async (outline) => {
            if (! outline) {
                return;
            }

            try {
                await styleOutline(outline, history.value.current.definitions ?? []);
            } catch {
                // The component stays open, without the tools for its classes.
            }
        },
        { immediate: true },
    );

    // Read the components on the canvas before a person opens one of them.
    watch(
        () => {
            if (pendingViews.size || opening.value || busy.value) {
                return;
            }

            const nodes = [...page.value.nodes, ...(focus.value ? context.value!.nodes : [])];

            return nodes.flatMap(({ id, source }) =>
                source?.vite && childViews.get(id)?.length ? [[id, source] as const] : [],
            );
        },
        (layers) => {
            for (const [id, source] of layers ?? []) {
                const preview = previewFor(source);

                if (preview) {
                    prepareOutlines(preview, definitionsIn(source, childViews.get(id)!));
                }
            }
        },
        { flush: 'post' },
    );

    const draftComponent = computed(() =>
        drawnComponents(layer.value?.source?.structure).find(
            (component) => component.path === child.value?.componentPath,
        ),
    );

    const extracted = computed(() =>
        layer.value?.source?.structure?.steps.find(
            (step) => step.kind === 'extract' && step.path === child.value?.componentPath,
        ),
    );

    async function edit(): Promise<void> {
        const parent = layer.value;
        const site = child.value;
        const source = parent?.source;

        if (
            ! parent ||
            ! source?.vite ||
            ! site?.componentPath ||
            ! box.value ||
            ! editable(source, site.componentPath, focus.value) ||
            busy.value ||
            opening.value
        ) {
            return;
        }

        const path = site.componentPath;

        const target = {
            owner: parent.id,
            site: site.id,
            project: source.vite,
            path,
            name: site.name,
            x: Math.round(box.value.x + site.x),
            y: Math.round(box.value.y + site.y),
            w: Math.ceil(site.w),
            h: Math.ceil(site.h),
        };

        if (draftComponent.value) {
            return enterFocus(target);
        }

        const saved = definition(source, path, site.importName);
        opening.value = true;

        try {
            const revision = previewFor(source)?.watched?.find(([file]) => file === path)?.[1];
            const cached = previews.get(keyFor(saved));
            const base =
                cached && (! revision || cached.version === revision)
                    ? cached
                    : await openOutline(saved, previewFor(source), revision);

            if (revision && base.version !== revision) {
                throw new Error(
                    'The component changed. Wait for the page to refresh and try again.',
                );
            }

            // The layer is a new object after each measurement of its height.
            const now = layer.value;

            if (now?.id !== parent.id || now.source !== source || child.value?.id !== site.id) {
                return;
            }

            const prior = history.value.current.definitions?.find(
                (candidate) =>
                    candidate.source?.path === saved.path && candidate.source?.vite === saved.vite,
            );

            if (prior && prior.definitionVersion !== base.version) {
                throw new Error('Component changed on disk. Review your draft first.');
            }

            activate(base);
            enterFocus({
                ...target,
                saved: { ...saved, ...shownContent(site) },
                version: base.version,
            });
        } catch (error) {
            toast(errorMessage(error));
        } finally {
            opening.value = false;
        }
    }

    async function open(): Promise<void> {
        const parent = layer.value?.source;
        const site = child.value;

        if (! parent?.vite || ! site?.componentPath || opening.value) {
            return;
        }

        const source = definition(parent, site.componentPath, site.importName);
        const existing = page.value.nodes.find(
            (candidate) => candidate.source && keyFor(candidate.source) === keyFor(source),
        );
        opening.value = true;

        try {
            if (! builtPreview(source)) {
                const result = await renderVite(source);

                if (childId.value !== site.id || layer.value?.source !== parent) {
                    return;
                }

                activate(result);
            }

            if (existing) {
                pick(existing.id);
                openTab('Design');
                fit();
            } else {
                insertVue(source);
            }
        } catch (error) {
            toast(errorMessage(error));
        } finally {
            opening.value = false;
        }
    }

    const extractInfo = computed(() => {
        const source = layer.value?.source;
        const catalog = localCatalog.value;
        const selection = site.value;

        if (
            ! source?.vite ||
            catalog?.id !== source.vite ||
            ! selection?.element ||
            ! selection.tree ||
            ! destinations.value?.parent ||
            focus.value ||
            selection.tree.duplicateBlocked ||
            selection.slot
        ) {
            return;
        }

        const folder = componentFolders(catalog.folders)[0];
        const entry = previewFor(source)?.entry;

        if (! entry || ! folder) {
            return;
        }

        const sites = targets(entry).filter(
            (target) => target.start >= selection.start && target.start < selection.tree!.end,
        );

        if (sites.some((target) => ! target.element)) {
            return;
        }

        const paths = [
            ...catalog.entries.map((entry) => entry.path.slice(catalog.name.length + 1)),
            ...page.value.nodes.flatMap((candidate) =>
                createdComponents(candidate.source?.structure).map((component) => component.path),
            ),
        ];
        const extension = source.path.slice(-4);
        const prop = selection.texts?.find((text) => text.prop)?.prop;
        const name = creationName(
            (prop ? layer.value!.name + ' ' + prop : child.value?.element?.label?.slice(0, 30)) ||
                layer.value!.name + ' ' + selection.name,
            folder,
            paths,
            extension,
        );
        const edits = Object.fromEntries(
            Object.entries(source.nested ?? {}).filter(([id]) =>
                sites.some((target) => target.id === id),
            ),
        );

        return {
            folder,
            name,
            extension,
            details: extractionDetails(sites),
            edits,
            id: selection.id,
        };
    });

    function extract(name: string): void {
        const info = extractInfo.value;

        if (! info) {
            return;
        }

        modal.value = false;
        void run({
            kind: 'extract',
            path: info.folder + '/' + name + info.extension,
            edits: info.edits,
            id: info.id,
        });
    }

    const variantFields = computed(() => {
        const candidate = layer.value;

        if (
            ! candidate?.source?.vite ||
            focus.value ||
            multiple.value ||
            ! previewFor(candidate.source)
        ) {
            return [];
        }

        if (child.value) {
            return child.value.componentPath ? child.value.fields : [];
        }

        return fields.get(fieldsKey(candidate.source)) ?? [];
    });

    const variantFile = computed(
        () => child.value?.componentPath ?? layer.value?.source?.path ?? '',
    );
    const variantKey = computed(() =>
        componentKey({
            path: variantFile.value,
            exportName: child.value ? child.value.name : layer.value?.source?.exportName,
        }),
    );

    // An older design keeps the variants under the path only.
    const availablePresets = computed(() =>
        (
            layer.value?.variations?.[variantKey.value] ??
            layer.value?.variations?.[variantFile.value]
        )?.filter((variant) =>
            Object.entries(variant.values).every(([key, value]) =>
                variantFields.value.some(
                    (field) => field.key === key && field.kind === typeof value,
                ),
            ),
        ),
    );

    function saveVariants(variants: Variant[]): void {
        modal.value = false;
        change((draft) => {
            const current = node(draft, selected.value)!;

            for (const candidate of draft.nodes) {
                if (
                    candidate === current ||
                    (current.linked && current.linked === candidate.linked)
                ) {
                    candidate.variations = {
                        ...candidate.variations,
                        [variantKey.value]: copy(variants),
                    };
                }
            }
        });
    }

    async function promote(variant: Variant): Promise<void> {
        modal.value = false;

        if (child.value) {
            await edit();

            if (! focus.value?.saved) {
                return;
            }
        }

        const changes: Record<string, string | number | boolean> = {};

        for (const [key, value] of Object.entries(variant.values)) {
            if (typeof value === 'object') {
                toast(t('instanceOnlyValues'));

                return;
            }

            changes[key] = value;
        }

        const { exportName } = layer.value!.source!;
        await run({ kind: 'defaults', id: 'defaults', exportName, changes });

        if (failure.value) {
            toast(failure.value.slice(0, 180));
        } else {
            toast(t('sharedDefaultsUpdated'));
        }
    }

    const commands = {
        canExplore: () => !! variantFields.value.length,
        explore: () => (modal.value = 'variants'),
        canExtract: () => !! extractInfo.value,
        extract: () => (modal.value = 'extract'),
    };

    return {
        commands,
        opening,
        extracted,
        draftComponent,
        variantFields,
        availablePresets,
        extractInfo,
        edit,
        open,
        extract,
        saveVariants,
        promote,
    };
}
