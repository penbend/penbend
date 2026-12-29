<script setup lang="ts">
import { CircleAlert, Unlink } from '@lucide/vue';
import { computed, inject, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { readTextHits, type TextHit, textTarget } from '../../core/directText';
import { computedColor } from '../../core/elementStyle';
import { errorMessage, previewEdits } from '../../core/utilities';
import { componentIn } from '../../frameworks/shared/nested';
import { hexColor, Skeleton } from '../controls';
import { chosenFonts, usePreviewFonts } from '../fonts/preview';
import { inspectionFrames } from '../inspector/boxModel';
import { rememberStop } from './apps';
import { vDocument } from './frame';
import {
    type Application,
    applications,
    childViews,
    componentHeights,
    fields,
    fieldsKey,
    horizontalOverflow,
    inlineWidths,
    keyFor,
    layerName,
    openedBoxes,
    pendingViews,
    previewFor,
    previews,
    readBox,
    readChildren,
    readFields,
    readRequests,
    refreshing,
    restoreFailures,
    restoring,
    schemaFields,
    type SlotBox,
    slotPositions,
} from './session';
import { componentPreview, filterDrafts, markers } from './useComponentPreview';
import { buildVariant, completeVite, localCatalog, openPages, sharedDocument } from './vite';

import type { Instance, Layer } from '../../core/model';

const { t } = useI18n();
const props = defineProps<{
    candidate?: import('./session').Preview;
    layerId: string;
    standalone?: boolean;
    slotColor?: string;
    hugWidth?: boolean;
    fillWidth?: boolean;
    fillHeight?: boolean;
    slotLayers?: { id: string; name: string; before: boolean; w: number; h: number }[];
    hoverChild?: string;
    source: Instance;
    definitions?: Layer[];
    colors?: Record<string, string>;
}>();
const key = computed(() => keyFor(props.source));
const emit = defineEmits<{ ready: []; error: [message: string] }>();
const preview = computed(() => previewFor(props.source) ?? props.candidate);
const controller = inject(componentPreview, null);
const shared = controller?.active;
const scope = computed(() => (shared?.value?.owner === props.layerId ? shared.value : undefined));
const scopedLayer = computed(() => scope.value?.definition.id);
const overlay = computed(() => {
    if (! scopedLayer.value) {
        return;
    }

    const box = openedBoxes.get(scopedLayer.value);

    return box
        ? { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' }
        : { display: 'none' };
});

// A positioned icon can precede the field it covers in source order. Keep
// the layer tree in template order and put floating hit areas on top.
const hitAreas = computed(() => {
    if (shared?.value && ! scope.value) {
        return [];
    }

    const children = childViews.get(scopedLayer.value ?? props.layerId) ?? [];
    const floating = children.filter((child) => child.element?.floating);

    if (! floating.length) {
        return children;
    }

    return children.filter((child) => ! child.element?.floating).concat(floating);
});
const composed = ref('');
const drafts = computed(() => filterDrafts(preview.value, props.source, props.definitions));
const dependencies = computed(() => drafts.value.compatible);
const request = computed(() => scope.value && markers(scope.value, dependencies.value));
watch(
    () => drafts.value.blocked.join(', '),
    (names) => {
        if (names) {
            controller?.toast(t('sourcesChanged', { names }));
        }
    },
    { immediate: true },
);
// A changed document loads out of sight behind the page on screen, and replaces
// that page after it reports its layers.
const documents = shallowRef<{ id: number; html: string }[]>([]);
// Which edits need a build is only known after these components are restored.
const restoringDrafts = computed(() =>
    dependencies.value.some(({ source }) => source && restoring.has(keyFor(source))),
);
const composing = computed(() => !! dependencies.value.length && ! composed.value);
const composeFailed = ref(false);
// The newest document does not have the last shared edits while the project still builds them.
const outdated = ref(false);
const doc = computed(() => {
    // The first page on screen already has the edits in its shared components.
    if (composing.value && ! composeFailed.value && ! documents.value.length) {
        return;
    }

    return composed.value || preview.value?.document;
});
const onScreen = ref(false);
const frame = ref<HTMLIFrameElement>();
const fonts = inject(chosenFonts);
const updateFonts = usePreviewFonts(frame);
const slotHits = ref<TextHit[]>([]);
const error = ref('');
const ready = ref(false);
// The application asked for more of its pages, so this document goes away soon.
const opening = ref(false);
const outlined = computed(() => (preview.value?.outline ? preview.value : undefined));
const failure = computed(
    () => error.value || (doc.value ? undefined : restoreFailures.get(key.value)),
);
const loading = computed(() => {
    if (failure.value) {
        return false;
    }

    if (! onScreen.value && (outlined.value || opening.value || refreshing.has(key.value))) {
        return true;
    }

    if (ready.value || onScreen.value) {
        return false;
    }

    return (
        !! doc.value ||
        composing.value ||
        restoring.has(key.value) ||
        (!! props.source.structure && previews.has(key.value))
    );
});
const pending = computed(() => {
    if (failure.value || ! doc.value) {
        return loading.value;
    }

    return opening.value || composing.value || ! onScreen.value || documents.value.length > 1;
});
watch(
    pending,
    (value) => {
        if (value) {
            pendingViews.add(props.layerId);
        } else {
            pendingViews.delete(props.layerId);
        }
    },
    { immediate: true },
);
const isPage = computed(() =>
    localCatalog.value?.entries.some(
        ({ type, path }) => type === 'page' && path === props.source.path,
    ),
);
// The colors of the outer element of the component.
const root = shallowRef<{ color: string; background: string }>();
// The iframe backdrop is editor chrome. Do not change project styles, nested
// components, rounded opaque roots, or the placeholder while a view loads.
const backdrop = computed(() => {
    if (! props.standalone || loading.value || failure.value || ! preview.value) {
        return;
    }

    // A browser shows a page on white.
    if (isPage.value) {
        return 'var(--preview-backdrop, #ffffff)';
    }

    if (root.value?.background !== 'transparent') {
        return;
    }

    const colors = { ...preview.value.colors, ...props.colors };
    const surface =
        colors['--color-surface'] ??
        colors['--color-background'] ??
        colors['--surface'] ??
        colors['--background'];
    const ink = hexColor(root.value.color);
    const fallback = ink && isDark(ink) ? '#f7f7f8' : '#242528';

    return 'var(--preview-backdrop, ' + (hexColor(surface ?? '') ?? fallback) + ')';
});

function isDark(color: string): boolean {
    const [red, green, blue] = [1, 3, 5].map((index) =>
        parseInt(color.slice(index, index + 2), 16),
    );

    return red * 0.299 + green * 0.587 + blue * 0.114 < 128;
}

// Use saved text only to estimate geometry. No component code runs in the editor.
const label = computed(() => props.source.values.label);
const skeletonWidth = computed(() => {
    const text = props.source.slots?.default;

    return props.hugWidth && text ? `calc(${text.length}ch + 24px)` : '100%';
});
watch(error, (value) => {
    if (value) {
        showNewest();
        onScreen.value = false;
        application = { ...application, error: value };
        applications.set(props.layerId, application);
        emit('error', value);
    }
});
// This component was only open on another page before. Here it needs a document of its own.
watch(
    outlined,
    (outline) => {
        if (outline) {
            completeVite(outline, props.source.structure).catch((currentError) => {
                error.value = errorMessage(currentError);
            });
        }
    },
    { immediate: true },
);
let timer = 0;
let application: Application = { requests: [] };

// Messages go to the newest document.
function setFrame(element: unknown, index: number): void {
    if (element && index === documents.value.length - 1) {
        frame.value = element as HTMLIFrameElement;
    }
}

function showNewest(): void {
    if (documents.value.length > 1) {
        documents.value = documents.value.slice(-1);
    }
}

function sendScope(): void {
    if (ready.value) {
        frame.value?.contentWindow?.postMessage(
            {
                action: 'scope',
                // An older document cannot find the layers of the last edits, and would clear them.
                scope: outdated.value ? undefined : request.value,
                styles: drafts.value.styles,
            },
            '*',
        );
    }
}

// A recompiled definition gets its new markers on ready. Sending them to the
// previous document would clear the selection while Vite is still working.
watch(
    [
        () => request.value?.path.join(' '),
        () => request.value?.token,
        () => JSON.stringify(drafts.value.styles),
        // The complete preview of an open component knows more about the same layers.
        () => scope.value?.definition.source && previewFor(scope.value.definition.source),
    ],
    ([path, token], [previousPath, previousToken]) => {
        if (path !== previousPath || token === previousToken) {
            sendScope();
        }
    },
);
// After an undo, the document on screen has the last edits again and does not load again.
watch(
    outdated,
    (value) => {
        if (! value && ! composeFailed.value) {
            sendScope();
        }
    },
    { flush: 'post' },
);
watch(scopedLayer, (current, _previous, cleanup) => {
    if (current) {
        cleanup(() => {
            childViews.delete(current);
            openedBoxes.delete(current);
        });
    }
});

function send(): void {
    if (! ready.value) {
        return;
    }

    let overrides;

    try {
        overrides = previewEdits(
            preview.value?.entry,
            JSON.parse(JSON.stringify(props.source.nested ?? {})),
        );
    } catch (currentError) {
        error.value = errorMessage(currentError);

        return;
    }

    frame.value?.contentWindow?.postMessage(
        {
            action: 'props',
            fonts: Array.from(fonts?.keys() ?? []),
            media: [
                ...new Set(
                    preview.value?.entry?.utilities?.families.flatMap(({ media }) => media ?? []),
                ),
            ],
            values: JSON.parse(JSON.stringify(props.source.values)),
            itemLabels: { ...props.source.itemLabels },
            slotColor: props.slotColor,
            fillWidth: props.fillWidth,
            fillHeight: props.fillHeight,
            measureComponent: true,
            slots: { ...props.source.slots },
            slotLayers: props.slotLayers?.map((slotLayer) => ({ ...slotLayer })),
            colors: { ...props.colors },
            ...overrides,
        },
        '*',
    );
}

function receive(event: MessageEvent): void {
    if (
        ! frame.value ||
        event.source !== frame.value.contentWindow ||
        event.origin !== 'null' ||
        event.data?.preview !== true
    ) {
        return;
    }

    updateFonts(event.data);
    clearTimeout(timer);

    if (Array.isArray(event.data.imitated)) {
        application = {
            ...application,
            imitated: event.data.imitated.map((name: unknown) => String(name).slice(0, 60)),
        };
        applications.set(props.layerId, application);

        return;
    }

    if (Array.isArray(event.data.failures)) {
        application = {
            ...application,
            failures: event.data.failures
                .slice(0, 5)
                .map((failure: unknown) => String(failure).slice(0, 250)),
        };
        applications.set(props.layerId, application);

        return;
    }

    if (event.data.problem) {
        rememberStop(props.source);
    }

    if (event.data.requests || event.data.problem) {
        const requests = new Map(application.requests.map((item) => [item.name, item]));

        for (const item of readRequests(event.data.requests)) {
            requests.set(item.name, item);
        }

        application = {
            ...application,
            requests: Array.from(requests.values()),
            problem: event.data.problem
                ? String(event.data.problem).slice(0, 250)
                : application.problem,
        };

        // Before that, the inspector shows the previous document.
        if (ready.value) {
            applications.set(props.layerId, application);
        }

        return;
    }

    if (typeof event.data.error === 'string') {
        const reason = event.data.error.slice(0, 250);
        const { problem } = application;
        // An app that did not start is probably the cause, and the person can correct that.
        const cause = problem ? t('applicationProblem', { problem }).replace(/\.?$/, '. ') : '';
        error.value = cause + reason;

        return;
    }

    if (Array.isArray(event.data.pages)) {
        const base = previews.get(key.value) ?? preview.value!;
        opening.value = true;
        openPages(base, event.data.pages)
            .catch((currentError) => {
                error.value = errorMessage(currentError);
            })
            .finally(() => (opening.value = false));

        return;
    }

    const entry = preview.value?.entry;

    if (Array.isArray(event.data.sites)) {
        if (ready.value) {
            showNewest();
            onScreen.value = true;
        }

        const height = event.data.componentHeight;

        if (Number.isInteger(height) && height > 0 && height <= 9999) {
            componentHeights.set(props.layerId, height);
        } else {
            componentHeights.delete(props.layerId);
        }

        if (! entry) {
            return;
        }

        if (event.data.overflow === true) {
            horizontalOverflow.add(props.layerId);
        } else {
            horizontalOverflow.delete(props.layerId);
        }

        if (props.slotLayers?.length && Array.isArray(event.data.slotBoxes)) {
            const boxes: Record<string, SlotBox> = {};

            for (const slotBox of event.data.slotBoxes.slice(0, props.slotLayers.length)) {
                if (
                    ! slotBox ||
                    ! props.slotLayers.some((item) => item.id === slotBox.id) ||
                    ! [slotBox.x, slotBox.y, slotBox.w, slotBox.h].every(Number.isFinite)
                ) {
                    continue;
                }

                const color =
                    typeof slotBox.color === 'string' && slotBox.color.length <= 120
                        ? slotBox.color
                        : undefined;
                boxes[slotBox.id] = {
                    x: slotBox.x,
                    y: slotBox.y,
                    w: slotBox.w,
                    h: slotBox.h,
                    color,
                };
            }

            if (JSON.stringify(boxes) !== JSON.stringify(slotPositions.get(props.layerId))) {
                slotPositions.set(props.layerId, boxes);
            }
        } else {
            slotPositions.delete(props.layerId);
        }

        const colors = Object.fromEntries(
            ['color', 'background'].map((name) => [
                name,
                computedColor(String(event.data.root?.[name] ?? '')),
            ]),
        ) as { color: string; background: string };

        if (JSON.stringify(colors) !== JSON.stringify(root.value)) {
            root.value = colors;
        }

        const width = event.data.inlineWidth;

        if (Number.isInteger(width) && width > 0 && width <= 9999) {
            inlineWidths.set(props.layerId, width);
        } else {
            inlineWidths.delete(props.layerId);
        }

        const { slots } = componentIn(entry, props.source.exportName);
        slotHits.value = slots
            ? readTextHits({}, event.data.slotHits).filter(
                  (hit) =>
                      Object.hasOwn(slots, hit.key) &&
                      hit.value === (props.source.slots?.[hit.key] ?? slots[hit.key]),
              )
            : [];
        const children = readChildren(
            entry,
            event.data.sites,
            event.data.media,
            props.source.nested,
        );

        for (const child of children) {
            inspectionFrames.set(child, frame.value);
        }

        childViews.set(props.layerId, children);

        const active = scope.value;
        const box = readBox(event.data.opened);
        const source = active?.definition.source;
        const definition = source && previewFor(source)?.entry;

        if (
            active &&
            box &&
            definition &&
            event.data.scope === request.value?.token &&
            Array.isArray(event.data.definition)
        ) {
            const local = readChildren(
                definition,
                event.data.definition,
                event.data.media,
                source?.nested,
            );

            for (const child of local) {
                inspectionFrames.set(child, frame.value);
                child.x -= box.x;
                child.y -= box.y;

                for (const hit of child.texts) {
                    hit.x -= box.x;
                    hit.y -= box.y;
                }
            }

            openedBoxes.set(active.definition.id, box);
            childViews.set(active.definition.id, local);
        }

        return;
    }

    if (! Array.isArray(event.data.fields)) {
        return;
    }

    const inputs =
        preview.value?.entry && componentIn(preview.value.entry, props.source.exportName);
    fields.set(
        fieldsKey(props.source),
        schemaFields(readFields(event.data.fields), inputs?.schema),
    );
    ready.value = true;
    applications.set(props.layerId, application);
    emit('ready');
    send();

    if (scope.value || Object.keys(drafts.value.styles).length) {
        sendScope();
    }
}

watch(
    [() => previews.get(key.value), () => JSON.stringify(props.source.structure)],
    async ([base], _, onCleanup) => {
        const structure = props.source.structure;

        if (! base || ! structure || preview.value) {
            return;
        }

        let stale = false;
        onCleanup(() => {
            stale = true;
        });

        try {
            await buildVariant(base, structure);
        } catch (currentError) {
            if (! stale) {
                error.value = errorMessage(currentError);
            }
        }
    },
    { immediate: true },
);
watch(
    [
        preview,
        () =>
            JSON.stringify(
                dependencies.value.map(({ source, definitionVersion }) => [
                    source,
                    definitionVersion,
                ]),
            ),
        restoringDrafts,
    ],
    ([base], _, cleanup) => {
        composeFailed.value = false;
        outdated.value = !! base && !! dependencies.value.length;

        if (! base || ! dependencies.value.length) {
            composed.value = '';

            return;
        }

        if (restoringDrafts.value) {
            return;
        }

        let stale = false;
        cleanup(() => {
            stale = true;
        });
        void sharedDocument(base, props.source, dependencies.value)
            .then((document) => {
                if (! stale) {
                    composed.value = document;
                    outdated.value = false;
                }
            })
            .catch(async (currentError) => {
                if (! stale) {
                    composeFailed.value = true;
                    outdated.value = false;
                    // The saved page loads first, because a new document clears the error.
                    await nextTick();
                    error.value = errorMessage(currentError);
                }
            });
    },
    { immediate: true },
);

function forgetLayers(): void {
    horizontalOverflow.delete(props.layerId);
    childViews.delete(props.layerId);
    slotPositions.delete(props.layerId);
    componentHeights.delete(props.layerId);
    inlineWidths.delete(props.layerId);
}

window.addEventListener('message', receive);
onUnmounted(() => {
    forgetLayers();
    applications.delete(props.layerId);
    pendingViews.delete(props.layerId);
    window.removeEventListener('message', receive);
    clearTimeout(timer);
});
let id = 0;
let shownEntry = preview.value?.entry;
watch(
    doc,
    (html) => {
        onScreen.value &&= !! html;

        // Layer IDs belong to one version of the source.
        if (! onScreen.value || shownEntry !== preview.value?.entry) {
            forgetLayers();
            slotHits.value = [];
        }

        shownEntry = preview.value?.entry;
        const current = onScreen.value ? documents.value.slice(0, 1) : [];
        documents.value = html ? [...current, { id: id++, html }] : [];
        ready.value = false;
        // The same application sends the same requests again. Keep their rows in the inspector.
        application = { requests: application.requests };
        error.value = '';
        clearTimeout(timer);

        if (html) {
            timer = window.setTimeout(() => (error.value = 'The preview did not start.'), 8000);
        }
    },
    { immediate: true },
);
watch(
    () =>
        JSON.stringify([
            props.source.values,
            props.source.slots,
            props.colors,
            props.source.nested,
            props.source.itemLabels,
            props.slotColor,
            props.fillWidth,
            props.fillHeight,
            props.slotLayers,
        ]),
    () => {
        if (ready.value) {
            error.value = '';
            send();
        }
    },
);
</script>
<template>
  <iframe
    v-for="({ id: documentId, html }, i) in documents"
    :key="documentId"
    :ref="(el) => setFrame(el, i)"
    v-document="html"
    :name="source.exportName"
    :class="{ incoming: i }"
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    :style="{ backgroundColor: backdrop }"
    :title="source.path"
    :data-pending="pending || undefined"
    tabindex="-1"
  />
  <div
    :class="scopedLayer ? 'shared-use' : 'contents'"
    :style="overlay"
    :data-layer="scopedLayer"
  >
    <div
      v-for="c in hitAreas"
      :key="c.id"
      :data-child="c.id"
      class="site"
      :class="{ targeted: hoverChild === c.id }"
      :data-site-name="c.name"
      :title="hoverChild === c.id ? layerName(c) : undefined"
      :style="{ left: c.x + 'px', top: c.y + 'px', width: c.w + 'px', height: c.h + 'px' }"
    >
      <template
        v-for="(hit, i) in c.texts"
        :key="i"
      >
        <span
          v-if="!hit.hidden && textTarget(c, hit, fields.get(fieldsKey(source)) ?? [])"
          :data-text-index="i"
          :data-page-slot="!c.element && hit.key.startsWith('$') ? hit.key : undefined"
          :title="hoverChild === c.id ? $t('doubleClickToEditText') : undefined"
          class="text-hit"
          :style="{
            left: hit.x - c.x + 'px',
            top: hit.y - c.y + 'px',
            width: hit.w + 'px',
            height: hit.h + 'px',
          }"
        />
      </template>
    </div>
  </div>
  <span
    v-for="hit in shared ? [] : slotHits"
    :key="hit.key"
    :data-slot-name="hit.key"
    :data-font-size="hit.size"
    :data-font-weight="hit.weight"
    class="text-hit"
    :title="$t('doubleClickToEditSlotText')"
    :style="{ left: hit.x + 'px', top: hit.y + 'px', width: hit.w + 'px', height: hit.h + 'px' }"
  />
  <div
    v-if="loading"
    class="view-loading"
    aria-busy="true"
    :aria-label="$t('restoringPreview')"
    role="status"
  >
    <Skeleton
      v-if="typeof label === 'string' && label"
      class="skeleton-label"
      :style="{ width: label.length + 'ch' }"
    />
    <Skeleton
      class="skeleton-body h-full max-w-full text-ui"
      :style="{ width: skeletonWidth }"
    />
    <span class="building">{{ $t('buildingPreview') }}</span>
  </div>
  <div
    v-if="!loading && (failure || !doc)"
    class="view-status"
  >
    <div class="view-message">
      <CircleAlert
        v-if="failure"
        aria-hidden="true"
        :size="14"
        class="shrink-0 text-critical"
      />
      <Unlink
        v-if="!failure"
        aria-hidden="true"
        :size="14"
        class="shrink-0 text-muted"
      />
      <div class="min-w-0">
        <b class="truncate">{{ source.path.split('/').at(-1) }}</b>
        <span>{{ failure || $t('reconnectInProjectLibrary') }}</span>
      </div>
    </div>
  </div>
</template>
<style scoped>
iframe.incoming {
    opacity: 0;
}
iframe.editing-text {
    pointer-events: auto;
}
iframe.editing-text ~ .shared-use,
iframe.editing-text ~ .contents,
iframe.editing-text ~ .text-hit {
    pointer-events: none;
}
.shared-use,
.site {
    position: absolute;
}
.text-hit {
    position: absolute;
}
.targeted .text-hit,
[data-slot-name] {
    cursor: text;
}
.site.targeted {
    outline: calc(1.5px / var(--z)) solid var(--pink);
    outline-offset: calc(-1.5px / var(--z));
}
iframe,
.view-loading,
.view-status {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    pointer-events: none;
}
.view-loading,
.view-status {
    container-type: size;
}
.skeleton-label {
    display: none;
}
@container (height >= 60px) and (height <= 140px) and (width >= 128px) {
    .skeleton-label {
        display: block;
        height: 12px;
        max-width: 65%;
        margin: 4px 0 10px;
    }
    .skeleton-label + .skeleton-body {
        height: min(var(--spacing-control-lg), calc(100% - 26px));
    }
}
/* A short wait needs no words. */
.building {
    display: none;
    position: absolute;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    padding: 0.5em 0.9em;
    border-radius: var(--radius-control);
    background: var(--color-surface);
    color: var(--color-ink);
    font-size: min(12px / var(--z, 1), max(12px, 5cqw));
    white-space: nowrap;
    animation: building 0.2s 1.2s both;
}
@keyframes building {
    from {
        opacity: 0;
    }
}
@container (height >= 120px) and (width >= 180px) {
    .building {
        display: block;
    }
}
.view-status {
    display: grid;
    place-items: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-quiet) 9%, transparent);
}
.view-message {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: min(100%, 28em);
    padding: 0.4em 0.7em;
    border-radius: var(--radius-control);
    background: var(--color-surface);
    color: var(--color-ink);
    /* Keep the message readable at each zoom, if its layer has the space. */
    font-size: min(12px / var(--z, 1), max(12px, 5cqw));
    line-height: 1.3;
    overflow-wrap: anywhere;
}
.view-message span {
    display: block;
}
.view-message svg {
    width: 1.2em;
    height: 1.2em;
}
.view-message b {
    display: none;
}
@container (height >= 64px) and (width >= 180px) {
    .view-message b {
        display: block;
        margin-bottom: 2px;
    }
}
</style>
