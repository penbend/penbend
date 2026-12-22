<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { type NestedValues, patchEntry } from '../../frameworks/shared/nested';
import { ToolButton } from '../controls';
import { keyFor, type Preview, previewFor, previews, sourceChanges } from '../preview/session';
import { combineDrafts, renderVite, StaleFile } from '../preview/vite';
import ReviewDiff from './_ReviewDiff.vue';
import ConflictView from './ConflictView.vue';
import ImpactFrame from './ImpactFrame.vue';
import { templateConflict } from './rebase';
import { reconcilePreview, type UpdatedReview } from './reconcilePreview';
import ReviewDialog from './ReviewDialog.vue';

import type { Layer, Page } from '../../core/model';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{
    layer: Layer;
    page: Page;
    instance: ReviewFrame;
    edits?: NestedValues;
}>();
const emit = defineEmits<{
    close: [];
    applied: [preview: Preview, edits: NestedValues, positions?: Map<string, number>];
}>();
const { t } = useI18n();
const source = props.layer.source!;
const preview = previews.get(keyFor(source))!;
const entry = previewFor(source)!.entry!;
const conflict = templateConflict(props.page, props.layer, entry);
const edits = props.edits ?? source.nested ?? {};
const count =
    (source.structure?.steps.length ?? 0) +
    Object.values(edits).reduce((total, fields) => total + Object.keys(fields).length, 0);
const disk = ref<string>();
const ready = ref(false);
const error = ref('');
const updated = shallowRef<UpdatedReview>();
const busyChecking = ref(false);
const staleSource = computed(() => sourceChanges.get(keyFor(source)));
let requestId = 0;
let checking: Preview | undefined;
const snapshots = ref(false);

onScopeDispose(() => {
    requestId++;
});

function invalidate(snapshot?: string): void {
    requestId++;
    checking = undefined;
    busyChecking.value = false;
    ready.value = false;
    disk.value ??= snapshot;
    updated.value = undefined;

    error.value = '';
}

async function rebuild(): Promise<void> {
    const current = ++requestId;
    busyChecking.value = true;
    error.value = '';

    try {
        const latest = await renderVite(preview.source, preview.isPage);

        if (requestId !== current) {
            return;
        }

        checking = latest;
        disk.value ??= latest.entry?.source;
        const plan = await reconcilePreview(props.page, props.layer, preview, entry, latest, edits);

        if (requestId === current) {
            updated.value = plan;
            ready.value = false;
        }
    } catch (failure) {
        if (requestId === current) {
            error.value = failure instanceof Error ? failure.message : String(failure);
        }
    } finally {
        if (requestId === current) {
            busyChecking.value = false;
        }
    }
}

watch(
    staleSource,
    (change, previous) => {
        // The filesystem poll may finish after a fresh review of the very same revision.
        if (checking?.watched && change) {
            const inputs = new Map(checking.watched);
            const revision = JSON.stringify(change.files.map((file) => [file, inputs.get(file)]));

            if (change.revision === revision) {
                return;
            }
        }

        const hadPlan = !! updated.value;
        invalidate();

        if (hadPlan) {
            error.value = t('changedAgain');
        } else if (! conflict && (disk.value === undefined || previous)) {
            void rebuild();
        }
    },
    { immediate: true },
);

async function apply(): Promise<void> {
    const plan = updated.value;

    if (! plan || ! ready.value || ! preview.writable) {
        return;
    }

    try {
        const { files } = await combineDrafts([plan.draft], plan.fingerprint);
        emit('applied', files[0].preview, edits, plan.positions);
    } catch (failure) {
        invalidate();

        if (failure instanceof StaleFile) {
            disk.value = failure.disk;
        }

        throw failure;
    }
}
</script>
<template>
  <ReviewDialog
    v-slot="{ busy }"
    :title="$t('reviewChanges')"
    class="visual-review"
    :recovery="!updated"
    :read-only="!preview.writable"
    :blocked="!ready || !updated"
    :path="layer.name + ' · ' + source.path"
    :count="conflict || !updated?.changes.length ? 0 : count"
    :submit="apply"
    @close="emit('close')"
  >
    <div

      class="grid gap-3"
    >
      <p
        v-if="busyChecking"
        role="status"
      >
        {{ $t('checkingLatest') }}
      </p>
      <p
        v-if="error || conflict"
        class="error"
        role="alert"
      >
        {{ error || conflict }}
      </p>
      <ToolButton
        v-if="!busyChecking && !updated && !conflict"
        :disabled="busy"
        @click="rebuild"
      >
        {{ $t('reapplyChanges') }}
      </ToolButton>
      <template v-if="updated">
        <strong>{{ $t('updatedReview') }}</strong>
        <div class="review-grid">
          <div class="review-fields">
            <ReviewDiff :changes="updated.changes" />
          </div>
          <div class="visual-pane updated-preview">
            <ImpactFrame
              :doc="updated.doc"
              :label="$t('selectedChanges')"
              :instance="instance"
              :width="instance.width"
              :component-preview="!preview.isPage"
              standalone
              @ready="ready = $event"
            />
          </div>
        </div>
      </template>
    </div>
    <ToolButton
      v-if="updated"
      :aria-expanded="snapshots"
      @click="snapshots = !snapshots"
    >
      {{ $t('originalVersions') }}
    </ToolButton>
    <ConflictView
      v-if="disk !== undefined"
      v-show="!updated || snapshots"
      :loaded="preview.entry!.source"
      :disk="disk"
      :proposed="patchEntry(entry, edits).code"
      :draft="patchEntry(entry, source.nested ?? {}).code"
      :path="source.path"
    />
  </ReviewDialog>
</template>
<style scoped>
.visual-review {
    width: min(1200px, 94vw);
    max-height: 92dvh;
}
.review-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
    gap: 20px;
}
.visual-pane {
    background: var(--worktop);
    padding: 16px;
    border-radius: 8px;
    overflow: auto;
    overflow-wrap: anywhere;
    max-height: 58dvh;
}
.updated-preview {
    max-height: 42dvh;
}
.review-grid .review-fields {
    overflow: auto;
    max-height: 58dvh;
}
@media (max-width: 850px) {
    .review-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

</style>
