<script lang="ts">
// Keep the index and selected File objects only in this tab, and release it on reload.
import { Diamond, File, FolderOpen, GripVertical, Palette, Plus, Search, X } from '@lucide/vue';
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';

const entries = shallowRef<Entry[]>([]);
const project = shallowRef('');
const skipped = shallowRef(0);
let remote: Instance['github'];
let inputs = new Map<string, File | string>();
const mode = shallowRef<'sample' | 'folder' | 'snapshot' | 'vite'>('folder');
</script>
<script setup lang="ts">
import { ColorSwatch, ControlGroup, InputControl, Overlay, SegmentedControl, ToolButton } from '../design-system';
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
import { canIndex, canPreview, catalogFile, type Entry, resolveColor, type Token } from './scan';
import { weekendEntries, weekendSources } from './weekend';

import type { Instance, Layer } from '../playground/model';
const emit = defineEmits<{
    insert: [source: Instance, page: boolean]
    place: [source: Instance, e?: PointerEvent]
    close: []
    create: []
    useColor: [name: string, value: string]
}>();
const props = defineProps<{
    repository?: string | null
    githubAccess?: import('./github').GitHubAccess
    branch?: string | null
    playground?: boolean
    layers?: Layer[]
    placement?: string
    placing?: boolean
    busy?: boolean
}>();
const canPlace = computed(
    () =>
        props.playground &&
        mode.value === 'vite' &&
        category.value === 'component' &&
        props.layers?.some(
            (n) =>
                (n.kind === 'frame' && ! n.locked && ! n.hidden) ||
                (n.source?.vite === vite.value?.id && n.source && previews.has(keyFor(n.source))),
        ),
);
const failure = ref('');
const chooser = ref<HTMLInputElement>();
const progress = ref(''),
    filter = ref(''),
    category = ref<'page' | 'component' | 'tokens'>('page');
const tokens = computed(() => entries.value.flatMap((e) => e.tokens));
const counts = computed(() => ({
    page: entries.value.filter((e) => e.type === 'page').length,
    component: entries.value.filter((e) => e.type === 'component').length,
    tokens: tokens.value.length,
}));
const search = computed(() => filter.value.toLowerCase().trim());
const files = computed(() =>
    entries.value.filter(
        (f) =>
            f.type === category.value &&
            (f.path + ' ' + f.uses.join(' ')).toLowerCase().includes(search.value),
    ),
);
const matches = computed(() =>
    tokens.value.filter((t) => [t.name, t.path, t.value].join(' ').toLowerCase().includes(search.value)),
);
const limit = ref(80);
const active = computed(() => (category.value === 'tokens' ? matches.value.length : files.value.length));
const visibleColors = computed(() =>
    matches.value
        .slice(0, limit.value)
        .map((token) => ({ token, color: resolveColor(token, tokens.value) })),
);
let stopped = false;
onUnmounted(() => {
    stopped = true;
});
function selectCategory(next: typeof category.value) {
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
) {
    failure.value = '';
    if (! name) disconnect();
    if (kind !== 'vite') vite.value = undefined;
    remote = undefined;
    inputs = sources;
    mode.value = kind;
    entries.value = list;
    project.value = name;
    skipped.value = missed;
    selectCategory(counts.value.page ? 'page' : counts.value.component ? 'component' : 'tokens');
    progress.value = '';
}
// A project update advances new inserts while existing layers keep their revision.
if (remote?.repositoryId && (
    remote.repositoryId !== props.githubAccess?.repositoryId ||
    remote.sha !== props.githubAccess.revision || remote.repo !== props.repository
)) {
    remote = undefined;
    project.value = '';
    entries.value = [];
    inputs = new Map();
    skipped.value = 0;
}
// The library can open before the saved canvas has finished reconnecting.
if (props.playground) {
    watch(
        [vite, () => [...previews.values()].some((p) => p.source.sample)],
        ([catalog, hasSample]) => {
            if (catalog && entries.value !== catalog.entries)
                complete(catalog.entries, catalog.name, catalog.skipped, undefined, 'vite');
            else if (! project.value && hasSample) weekend();
        },
        { immediate: true },
    );
}
const running = computed(() =>
    Array.from(previews.values()).filter((p) => p.source.vite && p.source.vite === vite.value?.id),
);
async function localVite(refresh = false) {
    failure.value = '';
    progress.value = 'Reading the local Vite project…';
    try {
        const catalog = await loadCatalog();
        if (stopped) return;
        if (refresh) {
            if (catalog.id !== vite.value?.id)
                throw Error('The active project changed. Click Local Vite to open it.');
            const updates: Preview[] = [];
            for (const item of running.value) {
                progress.value = 'Rebuilding ' + item.source.path + '…';
                updates.push(await renderVite(item.source, item.isPage));
                if (stopped) return;
            }
            updates.forEach(activate);
        }
        vite.value = catalog;
        complete(catalog.entries, catalog.name, catalog.skipped, undefined, 'vite');
        if (refresh) emit('close');
    } catch (error) {
        failure.value = String(error).slice(0, 480);
    } finally {
        progress.value = '';
    }
}
async function github() {
    if (! props.repository || progress.value) return;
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
    } catch (e) {
        failure.value = (e as Error).message;
    } finally {
        progress.value = '';
    }
}
async function scan() {
    const all = Array.from(chooser.value?.files || []);
    if (! all.length) return;
    const path = (f: File) => f.webkitRelativePath || f.name;
    const selected = all.filter((f) => canIndex(path(f)));
    const list: Entry[] = [];
    let missed = 0;
    for (let i = 0; i < selected.length; i += 12) {
        if (stopped) return;
        progress.value = 'Reading ' + (i + 1) + ' of ' + selected.length;
        await Promise.all(
            selected.slice(i, i + 12).map(async (f) => {
                if (f.size > 2_000_000) {
                    missed ++;
                    return;
                }
                try {
                    list.push(catalogFile(path(f), await f.text()));
                } catch {
                    missed ++;
                }
            }),
        );
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (stopped) return;
    complete(
        list.sort((a, b) => a.path.localeCompare(b.path)),
        path(all[0]).split('/')[0],
        missed,
        new Map(all.filter((f) => f.size <= 2_000_000 && canPreview(path(f))).map((f) => [path(f), f])),
    );
    chooser.value!.value = '';
}
function demo() {
    const sources = import.meta.glob('../../../example/*.{vue,css}', {
        query: '?raw',
        import: 'default',
        eager: true,
    }) as Record<string, string>;
    const data = Object.entries(sources).map(([path, text]) =>
        catalogFile('example/' + path.split('/').at(- 1), text),
    );
    const page = data.find((e) => e.name === 'Discover.vue');
    if (page) page.type = 'page';
    complete(data, 'Penbend · build snapshot', 0, undefined, 'snapshot');
}
function weekend() {
    complete(weekendEntries, 'Weekend · Vue 3', 0, weekendSources, 'sample');
}
function reference(f: Entry): Instance {
    if (mode.value === 'vite' && vite.value)
        return { path: f.path, vite: vite.value.id, stylesheet: vite.value.css, values: {} };
    return { path: f.path, github: remote, sample: mode.value === 'sample', values: {} };
}
function needsReconnect(f: Entry) {
    const key = keyFor(reference(f));
    return ! previews.has(key) && props.layers?.some((n) => n.source && keyFor(n.source) === key);
}
async function run(f: Entry) {
    const reconnect = needsReconnect(f);
    failure.value = '';
    progress.value = 'Compiling ' + f.name + '…';
    try {
        const source = reference(f);
        const sources = inputs;
        if (source.vite) {
            const preview = await renderVite(source, f.type === 'page');
            if (stopped) return;
            activate(preview);
        } else
            await connect(
                source,
                f.type === 'page',
                async (path) => {
                    const file = sources.get(path);
                    if (file === undefined) throw Error('Missing or excluded file ' + path);
                    return typeof file === 'string' ? file : file.text();
                },
                () => ! stopped,
            );
        if (stopped) return;
        if (reconnect) emit('close');
        else emit('insert', source, f.type === 'page');
    } catch (error) {
        failure.value = f.name + ' · ' + String(error).slice(0, 420);
    } finally {
        progress.value = '';
    }
}
function use(token: Token, value: string) {
    const name = token.name.slice(2);
    if (/^[a-zA-Z0-9_-]+$/.test(name)) emit('useColor', name, value);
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
          :disabled="!!progress"
          @click="demo"
        >
          {{ $t('browsePenbend') }}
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
            v-if="mode === 'vite' && playground"
            @click="emit('create')"
          >
            <Plus />{{ vite?.interrupted ? 'Recover file updates' : 'New Vue files' }}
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
              ? 'Review changes to Vue templates, props, Tailwind classes, inline styles and colors before applying them.'
              : 'Read-only connection. Drafts stay in Playground.'
          }}
        </p>
        <p
          v-if="! (mode === 'vite') && (category !== 'tokens' && playground && mode !== 'snapshot')"
          class="muted mb-2"
        >
          {{ $t('onlyRunProjectsYouTrustPreviewsExecuteVue') }}
          {{
            remote?.repositoryId ? 'Review template edits from Vue. Publishing requires GitHub write access.' : remote
              ? 'The file keeps the commit, paths and prop overrides.'
              : 'Paths and prop overrides are saved in this browser.'
          }}
        </p>
        <p
          v-if="! (mode === 'vite') && ! (category !== 'tokens' && playground && mode !== 'snapshot') && (mode === 'snapshot')"
          class="muted mb-2"
        >
          {{ $t('editThisSampleInDiscover') }}
        </p>
        <p
          v-if="! (mode === 'vite') && ! (category !== 'tokens' && playground && mode !== 'snapshot') && ! (mode === 'snapshot') && (!playground)"
          class="muted mb-2"
        >
          {{ $t('openPlaygroundToRunPreviews') }}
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
              v-for="f in files.slice(0, limit)"
              :key="f.path"
              class="row"
            >
              <details class="grow min-w-0">
                <summary class="row">
                  <component :is="category === 'page' ? File : Diamond" /><span
                    class="truncate"
                    :title="f.path"
                  >{{ f.path }}</span><span class="tag ml-auto">{{ f.uses.length }}
                    {{ f.uses.length === 1 ? 'tag' : 'tags' }}</span>
                </summary>
                <div class="muted pl-6 pb-3">
                  {{ f.uses.join(', ') || 'No custom tags found.' }}
                </div>
              </details>
              <ToolButton
                v-if="canPlace"
                class="component-grip"
                :disabled="busy"
                :tooltip="'Drag ' + f.name + ' into a frame or Vue preview'"
                @pointerdown.prevent="emit('place', reference(f), $event)"
                @click="!$event.detail && emit('place', reference(f))"
              >
                <GripVertical />{{ placement || 'Drag' }}
              </ToolButton>
              <ToolButton
                v-if="playground && mode !== 'snapshot'"
                variant="primary"
                :disabled="restoring.has(keyFor(reference(f)))"
                @click="run(f)"
              >
                {{ needsReconnect(f) ? 'Run & reconnect' : 'Run & insert' }}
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
                  :title="t.path"
                >
                  {{ t.path }} {{ $t('line') }} {{ t.line }}
                </div>
              </div>
              <ToolButton
                v-if="playground && color && /^[a-zA-Z0-9_-]+$/.test(t.name.slice(2))"
                :tooltip="$t('copyColorToPlayground')"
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
    border-top: 1px solid #ececec;
    overflow-wrap: anywhere;
}
summary {
    cursor: pointer;
}
summary:hover {
    background: #f7f7f7;
}
</style>
