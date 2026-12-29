<script setup lang="ts">
import { ArrowLeftRight, Check, Diamond, Search, X } from '@lucide/vue';
import { computed, onUnmounted, ref, shallowRef } from 'vue';

import { labelOf } from '../../core/componentList';
import { editInstance } from '../../core/instanceChanges';
import { errorMessage } from '../../core/utilities';
import { isReact } from '../../frameworks/adapter';
import { componentKey, resolveDraft, type Structure } from '../../frameworks/shared/structure';
import { DialogSurface, InputControl, ToolButton } from '../controls';
import LiveView from '../preview/LiveView.vue';
import {
    activate,
    builtPreview,
    childViews,
    fields,
    fieldsKey,
    keyFor,
    type Preview,
    previewFor,
    previews,
} from '../preview/session';
import { buildVariant, localCatalog, renderVite } from '../preview/vite';

import type { Instance, Layer } from '../../core/model';
import type { Site } from '../../frameworks/shared/nested';

const props = defineProps<{
    layer: Layer;
    source: Instance;
    site?: Site;
    colors?: Record<string, string>;
}>();
const emit = defineEmits<{ swap: [source: Instance, focus: string] }>();
const dialog = ref<HTMLDialogElement>();
const query = ref('');
const path = ref('');
const failure = ref('');
const waiting = ref(false);
const proposal = shallowRef<Instance>();
const candidate = shallowRef<Preview>();
const name = computed(() => props.site?.name ?? props.layer.name);
const available = computed(() => {
    const catalog = localCatalog.value;

    if (! catalog || catalog.id !== props.source.vite) {
        return [];
    }

    return catalog.entries.filter(
        (entry) =>
            entry.type === 'component' &&
            isReact(entry.path) === isReact(props.source.path) &&
            entry.path !== props.source.path &&
            (entry.path.split('/').slice(1).join('/') !== props.site?.componentPath ||
                entry.exportName !== props.site.importName),
    );
});
const entries = computed(() =>
    available.value.filter((entry) =>
        (labelOf(entry) + ' ' + entry.path).toLowerCase().includes(query.value.toLowerCase()),
    ),
);
const slot = 'swap-preview';
const target = computed(() => childViews.get(slot)?.find((child) => child.id === props.site?.id));
const area = computed(() =>
    props.site ? target.value : { x: 0, y: 0, w: props.layer.w, h: props.layer.h },
);
const zoom = computed(() => (area.value ? Math.min(1, 326 / area.value.w, 222 / area.value.h) : 1));
const applied = computed(() => {
    if (! proposal.value) {
        return {};
    }

    if (props.site) {
        return proposal.value.nested?.[props.site.id] ?? {};
    }

    return proposal.value.values;
});
const removed = computed(() => {
    if (! proposal.value) {
        return [];
    }

    const old = props.site ? props.source.nested?.[props.site.id] : props.source.values;
    const keys = new Set(Object.keys(old ?? {}).filter((key) => ! (key in applied.value)));

    if (props.site && proposal.value) {
        const attribute = previewFor(proposal.value)?.entry?.sites.find(
            (currentSite) => currentSite.id === props.site!.id,
        )?.attrs;

        for (const currentAttribute of props.site.attrs) {
            if (! attribute?.some((b) => b.key === currentAttribute.key)) {
                keys.add(currentAttribute.key);
            }
        }
    }

    return [...keys];
});
let token = 0;
let measureTimer: number | undefined;

function reset(): void {
    ++token;
    clearTimeout(measureTimer);
    proposal.value = undefined;
    candidate.value = undefined;
    failure.value = '';
    path.value = '';
    query.value = '';
    waiting.value = false;
}

onUnmounted(reset);

async function choose(entry: (typeof entries.value)[number]): Promise<void> {
    const { path: file, exportName } = entry;
    clearTimeout(measureTimer);
    ready.value = false;
    const current = ++token;
    path.value = componentKey(entry);
    failure.value = '';
    waiting.value = true;
    proposal.value = undefined;
    candidate.value = undefined;
    const { source, site } = props;

    try {
        if (! site) {
            const replacement: Instance = {
                vite: source.vite,
                path: file,
                exportName,
                stylesheet: source.stylesheet,
                ...(source.app && { app: source.app }),
                values: {},
            };
            const preview = builtPreview(replacement) ?? (await renderVite(replacement));

            if (token !== current) {
                return;
            }

            candidate.value = preview;
            proposal.value = replacement;

            return;
        }

        const base = previews.get(keyFor(source));

        if (! base?.entry || ! base.version) {
            throw new Error('Refresh this page in the project library.');
        }

        const structure: Structure = {
            version: base.version,
            steps: [
                ...(source.structure?.steps ?? []),
                {
                    kind: 'swap',
                    id: site.id,
                    path: file.split('/').slice(1).join('/'),
                    exportName,
                },
            ],
        };
        const draft = await buildVariant(base, structure);

        if (token !== current) {
            return;
        }

        const swapped = draft.entry?.sites.find((currentSite) => currentSite.id === site.id);

        if (! draft.entry || ! swapped?.componentPath) {
            throw new Error('Could not resolve this component.');
        }

        const clear = Object.keys(source.nested?.[site.id] ?? {}).filter(
            (key) => swapped.props?.[key] !== typeof source.nested![site.id][key],
        );
        const filtered = editInstance(
            source,
            site.id,
            Object.fromEntries(clear.map((key) => [key, undefined])),
        );
        const result = resolveDraft(
            base.entry,
            draft.entry,
            structure,
            filtered.nested ?? {},
            site.id,
        );
        proposal.value = { ...source, nested: result.nested, structure: result.structure };
    } catch (error) {
        if (token === current) {
            failure.value = errorMessage(error);
        }
    } finally {
        if (token === current) {
            waiting.value = false;
        }
    }
}

const ready = ref(false);

function rendered(): void {
    if (! proposal.value) {
        return;
    }

    if (! props.site) {
        const types = fields.get(fieldsKey(proposal.value)) ?? [];
        const values = Object.fromEntries(
            Object.entries(props.source.values).filter(([currentKey, value]) =>
                types.some((field) => field.key === currentKey && field.kind === typeof value),
            ),
        );
        const missing = types.filter(
            (field) => field.required && field.initial === undefined && ! (field.key in values),
        );

        if (missing.length) {
            failure.value =
                'Missing required props: ' + missing.map((field) => field.key).join(', ');

            return;
        }

        proposal.value = { ...proposal.value, values };
    } else {
        measureTimer = window.setTimeout(() => {
            if (! target.value && ! failure.value) {
                failure.value = 'This component did not render a visible element here.';
            }
        }, 5000);
    }

    ready.value = true;
}

function replace(): void {
    const source = proposal.value;

    if (! source || ! ready.value || ! area.value || failure.value) {
        return;
    }

    if (candidate.value) {
        activate(candidate.value);
    }

    dialog.value?.close();
    emit('swap', source, props.site?.id ?? '');
}

function show(): void {
    dialog.value?.showModal();
}

defineExpose({ available, show });
</script>
<template>
  <DialogSurface
    ref="dialog"
    class="swap"
    :aria-label="$t('swapComponent')"
    @close="reset"
    @keydown.stop
    @pointerdown.stop
  >
    <header class="row">
      <ArrowLeftRight /><strong class="grow">{{ $t('swap') }} {{ name }}</strong><ToolButton
        variant="icon"
        :tooltip="$t('closeSwap')"
        @click="dialog?.close()"
      >
        <X />
      </ToolButton>
    </header>
    <div class="body">
      <div class="files">
        <label><Search /><InputControl
          v-model="query"
          variant="bare"
          :placeholder="$t('findAComponent')"
          :aria-label="$t('findAComponent')"
          autofocus
        /></label>
        <div class="list">
          <ToolButton
            v-for="e in entries"
            :key="componentKey(e)"
            :tooltip="e.path"
            :aria-pressed="path === componentKey(e)"
            @click="choose(e)"
          >
            <Diamond /><span class="truncate">{{ labelOf(e) }}</span><Check
              v-if="path === componentKey(e)"
            />
          </ToolButton>
          <p v-if="!entries.length">
            {{ $t('noMatchingComponents') }}
          </p>
        </div>
      </div>
      <div class="sample">
        <p
          v-if="failure"
          role="alert"
        >
          {{ failure }}
        </p>
        <p v-if="! (failure) && (waiting)">
          {{ $t('buildingPreview') }}
        </p>
        <template v-if="! (failure) && ! (waiting) && (proposal)">
          <div
            class="crop"
            :class="{ measuring: !area }"
            :style="{
              width: (area?.w ?? 280) * zoom + 'px',
              height: (area?.h ?? 170) * zoom + 'px',
            }"
          >
            <div
              class="render"
              :style="{
                width: layer.w + 'px',
                height: layer.h + 'px',
                transform:
                  'scale(' +
                  zoom +
                  ') translate(' +
                  -(area?.x ?? 0) +
                  'px,' +
                  -(area?.y ?? 0) +
                  'px)',
              }"
            >
              <LiveView
                :key="path"
                :layer-id="slot"
                :source="proposal"
                :candidate="candidate"
                :colors="colors"
                @ready="rendered"
                @error="failure = $event"
              />
            </div>
          </div>
          <p v-if="!area || !ready">
            {{ $t('rendering') }}
          </p>
        </template>
        <p v-if="! (failure) && ! (waiting) && ! (proposal)">
          {{ $t('chooseAComponentToPreviewItHere') }}
        </p>
      </div>
    </div>
    <footer class="row">
      <p class="grow">
        {{
          removed.length
            ? 'Drops incompatible props · ' + removed.join(', ')
            : 'Keeps compatible props'
        }}
      </p>
      <ToolButton @click="dialog?.close()">
        {{ $t('cancel') }}
      </ToolButton><ToolButton
        variant="primary"
        :disabled="!proposal || !ready || !area || !!failure"
        @click="replace"
      >
        {{ $t('swap') }}
      </ToolButton>
    </footer>
  </DialogSurface>
</template>
<style scoped>
.swap {
    padding: 0;
    width: min(614px, 96vw);
}
.swap header,
.swap footer {
    padding: 10px 14px;
    gap: 8px;
    height: auto;
    display: flex;
}
.swap .body {
    display: grid;
    grid-template-columns: 38% 1fr;
    height: min(324px, 55vh);
    border-block: 1px solid var(--divider);
}
.files {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--divider);
}
.list {
    padding: 6px;
    overflow: auto;
}
.swap .files button {
    justify-content: flex-start;
    display: flex;
    width: 100%;
    gap: 8px;
    align-items: center;
    padding: 0 9px;
}
.files button[aria-pressed='true'] {
    background: var(--active);
}
.files label {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 6px;
    padding: 7px;
    background: var(--surface);
    border-radius: 6px;
}
.files input {
    width: 100%;
    background: transparent;
    color: inherit;
}
.files button svg:last-child {
    margin-left: auto;
}
.sample {
    display: grid;
    place-items: center;
    overflow: hidden;
    background: var(--surface);
}
.swap p {
    color: var(--subtle-ui);
    padding: 4px;
    overflow-wrap: anywhere;
    white-space: normal;
}
.crop.measuring {
    position: absolute;
    opacity: 0.01;
}
.crop {
    overflow: hidden;
    pointer-events: none;
}
.render {
    transform-origin: top left;
    position: relative;
}
.render :deep(iframe) {
    width: 100%;
    height: 100%;
    border: 0;
}
</style>
