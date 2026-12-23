<script lang="ts">
// Keep the index and selected File objects only in this tab, and release it on reload.
import { Diamond, File, FolderOpen, GripVertical, Palette, Plus, Search, X } from '@lucide/vue';
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';

const entries = shallowRef<Entry[]>([]);
const project = shallowRef('');
const skipped = shallowRef(0);
let remote: Instance['github'];
let inputs = new Map<string, File | string>();
const mode = shallowRef<'sample' | 'folder' | 'vite'>('folder');
</script>
<script setup lang="ts">
import { errorMessage } from '../../core/utilities';
import {
    canPreview,
    type Entry,
    indexable,
    inspectFile,
    resolveColor,
    type Token,
} from '../../frameworks/shared/scan';
import {
    ColorSwatch,
    ControlGroup,
    InputControl,
    Overlay,
    SegmentedControl,
    ToolButton,
} from '../controls';
import {
    activate,
    connect,
    disconnect,
    keyFor,
    type Preview,
    previews,
    restoring,
} from '../preview/session';
import { loadCatalog, renderVite, localCatalog as vite } from '../preview/vite';
import { weekendEntries, weekendSources } from './weekend';

import type { Instance, Layer } from '../../core/model';

const emit = defineEmits<{
    insert: [source: Instance, page: boolean];
    place: [source: Instance, event?: PointerEvent];
    close: [];
    create: [];
    useColor: [name: string, value: string];
}>();
const props = defineProps<{
    repository?: string | null;
    githubAccess?: import('./github').GitHubAccess;
    branch?: string | null;
    layers?: Layer[];
    placement?: string;
    placing?: boolean;
    busy?: boolean;
}>();
const canPlace = computed(
    () =>
        mode.value === 'vite' &&
        category.value === 'component' &&
        props.layers?.some(
            (layer) =>
                (layer.kind === 'frame' && ! layer.locked && ! layer.hidden) ||
                (layer.source?.vite === vite.value?.id &&
                    layer.source &&
                    previews.has(keyFor(layer.source))),
        ),
);
const failure = ref('');
const chooser = ref<HTMLInputElement>();
const progress = ref('');
const filter = ref('');
const category = ref<'page' | 'component' | 'tokens'>('page');
const tokens = computed(() => entries.value.flatMap((entry) => entry.tokens));
const counts = computed(() => ({
    page: entries.value.filter((entry) => entry.type === 'page').length,
    component: entries.value.filter((entry) => entry.type === 'component').length,
    tokens: tokens.value.length,
}));
const search = computed(() => filter.value.toLowerCase().trim());
const files = computed(() =>
    entries.value.filter(
        (entry) =>
            entry.type === category.value &&
            (entry.path + ' ' + entry.uses.join(' ')).toLowerCase().includes(search.value),
    ),
);
const matches = computed(() =>
    tokens.value.filter((t) =>
        [t.name, t.path, t.value].join(' ').toLowerCase().includes(search.value),
    ),
);
const limit = ref(80);
const active = computed(() =>
    category.value === 'tokens' ? matches.value.length : files.value.length,
);
const visibleColors = computed(() =>
    matches.value
        .slice(0, limit.value)
        .map((token) => ({ token, color: resolveColor(token, tokens.value) })),
);
let stopped = false;
onUnmounted(() => {
    stopped = true;
});

function selectCategory(next: typeof category.value): void {
    category.value = next;
    filter.value = '';
    limit.value = 80;
}

function complete(
    list: Entry[],
    name: string,
    missed: number,
    sources = new Map<string, File | string>(),
    kind: typeof mode.value = 'folder',
): void {
    failure.value = '';

    if (! name) {
        disconnect();
    }

    if (kind !== 'vite') {
        vite.value = undefined;
    }

    remote = undefined;
    inputs = sources;
    mode.value = kind;
    entries.value = list;
    project.value = name;
    skipped.value = missed;
    const fallback = counts.value.component ? 'component' : 'tokens';
    selectCategory(counts.value.page ? 'page' : fallback);
    progress.value = '';
}

// A project update advances new inserts while existing layers keep their revision.
if (
    remote?.repositoryId &&
    (remote.repositoryId !== props.githubAccess?.repositoryId ||
        remote.sha !== props.githubAccess.revision ||
        remote.repo !== props.repository)
) {
    remote = undefined;
    project.value = '';
    entries.value = [];
    inputs = new Map();
    skipped.value = 0;
}

// The library can open before the saved canvas has finished reconnecting.
watch(
    [vite, () => [...previews.values()].some((p) => p.source.sample)],
    ([catalog, hasSample]) => {
        if (catalog && entries.value !== catalog.entries) {
            complete(catalog.entries, catalog.name, catalog.skipped, undefined, 'vite');
        } else if (! project.value && hasSample) {
            weekend();
        }
    },
    { immediate: true },
);
const running = computed(() =>
    Array.from(previews.values()).filter((p) => p.source.vite && p.source.vite === vite.value?.id),
);

async function localVite(refresh = false): Promise<void> {
    failure.value = '';
    progress.value = 'Reading the local Vite project…';

    try {
        const catalog = await loadCatalog();

        if (stopped) {
            return;
        }

        if (refresh) {
            if (catalog.id !== vite.value?.id) {
                throw Error('The active project changed. Click Local Vite to open it.');
            }

            const updates: Preview[] = [];

            for (const item of running.value) {
                progress.value = 'Rebuilding ' + item.source.path + '…';
                updates.push(await renderVite(item.source, item.isPage));

                if (stopped) {
                    return;
                }
            }

            updates.forEach(activate);
        }

        vite.value = catalog;
        complete(catalog.entries, catalog.name, catalog.skipped, undefined, 'vite');

        if (refresh) {
            emit('close');
        }
    } catch (error) {
        failure.value = errorMessage(error).slice(0, 480);
    } finally {
        progress.value = '';
    }
}

async function github(): Promise<void> {
    if (! props.repository || progress.value) {
        return;
    }

    failure.value = '';
    progress.value = 'Opening GitHub…';

    try {
        const { githubProject } = await import('./github');
        const repo = props.repository;
        const { list, sources, missed, revision } = await githubProject(
            repo,
            (s) => (progress.value = s),
            props.githubAccess,
        );

        if (! stopped) {
            complete(list, repo + ' · ' + revision.slice(0, 7), missed, sources);
            remote = { repo, sha: revision, repositoryId: props.githubAccess?.repositoryId };
        }
    } catch (error) {
        failure.value = (error as Error).message;
    } finally {
        progress.value = '';
    }
}

async function scan(): Promise<void> {
    const all = Array.from(chooser.value?.files || []);

    if (! all.length) {
        return;
    }

    function path(file: File): string {
        return file.webkitRelativePath || file.name;
    }

    const selected = all.filter((file) => indexable(path(file)));
    const list: Entry[] = [];
    let missed = 0;

    for (let i = 0; i < selected.length; i += 12) {
        if (stopped) {
            return;
        }

        progress.value = 'Reading ' + (i + 1) + ' of ' + selected.length;
        await Promise.all(
            selected.slice(i, i + 12).map(async (file) => {
                if (file.size > 2_000_000) {
                    missed++;

                    return;
                }

                try {
                    const item = await inspectFile(path(file), await file.text());

                    if (item) {
                        list.push(item);
                    }
                } catch {
                    missed++;
                }
            }),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (stopped) {
        return;
    }

    complete(
        list.sort((a, b) => a.path.localeCompare(b.path)),
        path(all[0]).split('/')[0],
        missed,
        new Map(
            all
                .filter((file) => file.size <= 2_000_000 && canPreview(path(file)))
                .map((file) => [path(file), file]),
        ),
    );
    chooser.value!.value = '';
}

function weekend(): void {
    complete(weekendEntries, 'Weekend · Vue 3', 0, weekendSources, 'sample');
}

function reference(entry: Entry): Instance {
    if (mode.value === 'vite' && vite.value) {
        return {
            path: entry.path,
            exportName: entry.exportName,
            vite: vite.value.id,
            stylesheet: vite.value.css,
            values: {},
        };
    }

    return {
        path: entry.path,
        exportName: entry.exportName,
        github: remote,
        sample: mode.value === 'sample',
        values: {},
    };
}

function needsReconnect(entry: Entry): boolean | undefined {
    const key = keyFor(reference(entry));

    return (
        ! previews.has(key) &&
        props.layers?.some((layer) => layer.source && keyFor(layer.source) === key)
    );
}

async function run(entry: Entry): Promise<void> {
    const reconnect = needsReconnect(entry);
    failure.value = '';
    progress.value = 'Compiling ' + entry.name + '…';

    try {
        const source = reference(entry);
        const sources = inputs;

        if (source.vite) {
            const preview = await renderVite(source, entry.type === 'page');

            if (stopped) {
                return;
            }

            activate(preview);
        } else {
            await connect(
                source,
                entry.type === 'page',
                async (path) => {
                    const file = sources.get(path);

                    if (file === undefined) {
                        throw Error('Missing or excluded file ' + path);
                    }

                    return typeof file === 'string' ? file : file.text();
                },
                () => ! stopped,
            );
        }

        if (stopped) {
            return;
        }

        if (reconnect) {
            emit('close');
        } else {
            emit('insert', source, entry.type === 'page');
        }
    } catch (error) {
        failure.value = entry.name + ' · ' + errorMessage(error).slice(0, 420);
    } finally {
        progress.value = '';
    }
}

function use(token: Token, value: string): void {
    const name = token.name.slice(2);

    if (/^[a-zA-Z0-9_-]+$/.test(name)) {
        emit('useColor', name, value);
    }
}
</script>
<template>
  <Overlay
    :class="{ placing }"
    @click.self="emit('close')"
    @keydown.esc="!placing && emit('close')"
  >
    <div
      class="review library"
      role="dialog"
      aria-modal="true"
      :aria-label="$t('projectLibrary')"
    >
      <div class="row">
        <FolderOpen />
        <h2>{{ $t('projectLibrary') }}</h2>
        <span class="tag">{{
          remote?.repositoryId ? 'GitHub drafts' : mode === 'vite' && vite?.writable ? 'Reviewed writes' : 'Read-only'
        }}</span>
        <ToolButton
          variant="icon"
          class="ml-auto"
          :tooltip="$t('closeLibrary')"
          @click="emit('close')"
        >
          <X />
        </ToolButton>
      </div>
      <p class="muted mt-2">
        {{ $t('browsePagesComponentsAndCSSTokensLocalVite') }}
      </p>
      <input
        ref="chooser"
        type="file"
        multiple
        webkitdirectory
        hidden
        @change="scan"
      >
      <div class="row flex-wrap my-4">
        <ToolButton
          v-if="repository"
          variant="primary"
          :disabled="!!progress"
          @click="github"
        >
          {{ $t('gitHub') }} {{ repository }}{{ branch ? ' · ' + branch : '' }}
        </ToolButton>
        <ToolButton
          :class="{ primary: !repository }"
          :disabled="!!progress"
          @click="localVite()"
        >
          {{ $t('localVite') }}
        </ToolButton>
        <ToolButton
          :disabled="!!progress"
          @click="chooser?.click()"
        >
          {{ $t('chooseFolder') }}
        </ToolButton><ToolButton
          :disabled="!!progress"
          @click="weekend"
        >
          {{ $t('tryExample') }}
        </ToolButton>
        <ToolButton
          v-if="project && !progress"
          class="ml-auto"
          @click="complete([], '', 0)"
        >
          {{ $t('clear') }}
        </ToolButton>
      </div>
      <p v-if="progress">
        {{ progress }}
      </p>
      <p
        v-if="failure"
        class="error break-words mb-3"
      >
        {{ failure }}
      </p>
      <template v-if="project && !progress">
        <div class="row mb-3">
          <strong>{{ project }}</strong><span
            v-if="skipped"
            class="muted"
          >{{ skipped }} {{ $t('largeOrUnparsedFilesSkipped') }}</span>
          <span
            v-if="mode === 'vite'"
            class="muted truncate"
          >{{
            vite?.css || 'Component styles'
          }}</span>
          <ToolButton
            v-if="mode === 'vite'"
            @click="emit('create')"
          >
            <Plus />{{ vite?.interrupted ? 'Recover file updates' : vite?.stack?.includes('React') && ! vite?.stack?.includes('Vue') ? 'New React files' : 'New Vue files' }}
          </ToolButton>
          <ToolButton
            v-if="mode === 'vite' && running.length"
            class="ml-auto"
            @click="localVite(true)"
          >
            {{ $t('refreshPreviews') }}
          </ToolButton>
        </div>
        <details
          v-if="mode === 'vite' && vite"
          class="muted mb-3 break-words"
        >
          <summary>
            {{ $t('projectSetup') }} {{ vite.writable ? 'Apply enabled' : 'Read only' }}
          </summary>
          <p>
            {{ vite.stack?.length ? vite.stack.join(' · ') + ' · ' : '' }}{{ vite.config }} {{ $t('dot') }}
            {{ vite.css || 'No global CSS' }} {{ $t('dot') }}
            {{ vite.setup || 'Standalone preview' }}
          </p>
          <template v-if="running[0]?.diagnostics">
            <p>{{ $t('aliases') }} {{ running[0].diagnostics.aliases.join(', ') || 'None' }}</p>
            <p>{{ $t('plugins') }} {{ running[0].diagnostics.plugins.join(', ') || 'None' }}</p>
          </template>
          <p v-if="! (running[0]?.diagnostics)">
            {{ $t('runAPreviewToInspectResolvedPluginsAnd') }}
          </p>
        </details>
        <details
          v-if="mode === 'vite'"
          class="muted mb-3"
        >
          <summary>{{ $t('connectAnotherViteProject') }}</summary>
          {{ $t('inTheDesignToolDirectorySelectATrusted') }}
          <pre class="my-2 select-text overflow-auto">
          {{ $t('npmRunConnectPathToProjectSrcStyle') }}</pre>
          {{ $t('theStylesheetPathIsOptionalAdd') }} <code>{{ $t('write') }}</code> {{ $t('toEnableReviewedVueAndCSSEditsClick') }}
        </details>
        <SegmentedControl>
          <ToolButton
            v-for="(label, k) in {
              page: 'Pages',
              component: 'Components',
              tokens: 'Tokens',
            }"
            :key="k"
            :active="category === k"
            @click="selectCategory(k)"
          >
            {{ label }} {{ counts[k] }}
          </ToolButton>
        </SegmentedControl>
        <ControlGroup
          as="div"
          class="my-3"
        >
          <Search /><InputControl
            v-model="filter"
            variant="bare"
            :placeholder="$t('filterNamesPathsOrValues')"
          />
        </ControlGroup>
        <p
          v-if="mode === 'vite'"
          class="muted mb-2"
        >
          {{ $t('onlyRunProjectsYouTrustSavedPreviewsRebuild') }}
          {{
            vite?.writable
              ? 'Review changes to templates, props, Tailwind classes, inline styles and colors before applying them.'
              : 'Read-only connection. Drafts stay in this design.'
          }}
        </p>
        <p
          v-if="! (mode === 'vite') && (category !== 'tokens')"
          class="muted mb-2"
        >
          {{ $t('onlyRunProjectsYouTrustPreviewsExecuteVue') }}
          {{
            remote?.repositoryId ? 'Review template edits before publishing. Publishing requires GitHub write access.' : remote
              ? 'The file keeps the commit, paths and prop overrides.'
              : 'Paths and prop overrides are saved in this browser.'
          }}
        </p>
        <p
          v-if="canPlace"
          class="muted mb-2"
        >
          {{ $t('dragTheGripOntoAFrameOrVue') }}
        </p>
        <div class="library-rows">
          <p
            v-if="!active"
            class="muted p-2"
          >
            {{ $t('noMatching') }} {{ category === 'tokens' ? 'tokens' : 'files' }}.
          </p>
          <template v-if="category !== 'tokens'">
            <div
              v-for="entry in files.slice(0, limit)"
              :key="entry.path"
              class="row"
            >
              <details class="grow min-w-0">
                <summary class="row">
                  <component :is="category === 'page' ? File : Diamond" /><span
                    class="truncate"
                    :data-tooltip="entry.path"
                  >{{ entry.path }}</span><span class="tag ml-auto">{{ entry.uses.length }}
                    {{ entry.uses.length === 1 ? 'tag' : 'tags' }}</span>
                </summary>
                <div class="muted pl-6 pb-3">
                  {{ entry.uses.join(', ') || 'No custom tags found.' }}
                </div>
              </details>
              <ToolButton
                v-if="canPlace"
                class="component-grip"
                :disabled="busy"
                :tooltip="$t('dragComponent', { name: entry.name })"
                @pointerdown.prevent="emit('place', reference(entry), $event)"
                @click="!$event.detail && emit('place', reference(entry))"
              >
                <GripVertical />{{ placement || 'Drag' }}
              </ToolButton>
              <ToolButton
                variant="primary"
                :disabled="restoring.has(keyFor(reference(entry)))"
                @click="run(entry)"
              >
                {{ needsReconnect(entry) ? 'Run & reconnect' : 'Run & insert' }}
              </ToolButton>
            </div>
          </template>
          <template v-if="! (category !== 'tokens')">
            <div
              v-for="({ token: t, color }, i) in visibleColors"
              :key="i"
              class="row token-line"
            >
              <ColorSwatch
                v-if="color"
                class="swatch"
                :color="color"
                :size="18"
              /><Palette v-if="! (color)" />
              <div class="grow min-w-0">
                <b>{{ t.name }}</b> {{ $t('dot') }} {{ t.value }}
                <div
                  class="muted truncate"
                  :data-tooltip="t.path"
                >
                  {{ t.path }} {{ $t('line') }} {{ t.line }}
                </div>
              </div>
              <ToolButton
                v-if="color && /^[a-zA-Z0-9_-]+$/.test(t.name.slice(2))"
                :tooltip="$t('copyColorToCanvas')"
                @click="use(t, color)"
              >
                <Plus />{{ $t('useColor') }}
              </ToolButton>
            </div>
          </template>
          <ToolButton
            v-if="active > limit"
            variant="item"
            @click="limit += 80"
          >
            {{ $t('showMore') }}
          </ToolButton>
        </div>
      </template>
    </div>
  </Overlay>
</template>
<style scoped>
.library-rows {
    max-height: 42vh;
    overflow: auto;
}
summary,
.token-line {
    padding: 10px 5px;
    border-top: 1px solid var(--divider, var(--color-line));
    overflow-wrap: anywhere;
}
summary {
    cursor: pointer;
}
summary:hover {
    background: var(--surface, var(--color-raised));
}
</style>
