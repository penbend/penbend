<script setup lang="ts">
import { Eye } from '@lucide/vue';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { type NestedValues, patchEntry, targets } from '../../frameworks/vue/nested';
import { templateDiff } from '../../frameworks/vue/structure';
import { InputControl, ToolButton } from '../../ui';
import { templateConflict } from '../interactions/rebase';
import ImpactFrame from '../preview/ImpactFrame.vue';
import { keyFor, type Preview, previewFor, previews, sourceChanges } from '../preview/session';
import { renderVite, reviewVite, StaleFile } from '../preview/vite';
import ReviewDiff from './_ReviewDiff.vue';
import ConflictView from './ConflictView.vue';
import { type PendingOperations, rebaseOperations } from './operations';
import { type PartialReview, reviewOperations } from './partialReview';
import { reconcilePreview, type UpdatedReview } from './reconcilePreview';
import ReviewDialog from './ReviewDialog.vue';

import type { Layer, Page } from '../../core/model';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{ layer: Layer; page: Page; instance: ReviewFrame }>();
const emit = defineEmits<{
    close: [];
    applied: [
        preview: Preview,
        edits: NestedValues,
        positions?: Map<string, number>,
        pending?: PendingOperations,
    ];
}>();
const { t } = useI18n();
const source = props.layer.source!;
const preview = previews.get(keyFor(source))!;
const entry = previewFor(source)!.entry!;
const steps = source.structure?.steps ?? [];
const checked = ref(steps.map((_, index) => index));
const partial = computed(() => checked.value.length !== steps.length);
const selection = shallowRef<PartialReview>();
const operations = steps.map((step, index) => {
    const site =
        targets(entry).find((item) => item.id === step.id) ??
        targets(preview.entry!).find((item) => item.id === step.id);
    let name = site?.name ?? step.id;

    if (step.kind === 'defaults') {
        name = Object.keys(step.changes).join(', ');
    }

    if ('path' in step) {
        name = step.path.split('/').at(-1)!;
    }

    if (step.kind === 'insert') {
        name = step.tag;
    }

    return { index, kind: step.kind, name };
});
const conflict = templateConflict(props.page, props.layer, entry);
const groups = targets(entry).flatMap((site) => {
    const values = source.nested?.[site.id];

    if (! values) {
        return [];
    }

    const fields = Object.entries(values).map(([key, value]) => {
        const supported =
            !! site.element ||
            (key === '$text' && !! site.slotText) ||
            site.props?.[key] === typeof value ||
            (typeof value === 'object' && !! site.schema?.[key]);
        const unsupportedReason = supported ? '' : 'Export only';
        const changed = patchEntry(entry, { [site.id]: { [key]: value } }).changes.length > 0;
        const utility = site.element?.classes?.fields.find((utility) => utility.key === key);

        return {
            key,
            label: key === '$text' ? 'Text' : (utility?.label ?? key),
            display: utility
                ? (utility.current ? utility.current + ' → ' : '+ ') + value
                : JSON.stringify(value),
            value,
            id: site.id + '.' + key,
            reason: changed ? unsupportedReason : 'Unchanged',
        };
    });

    return [{ site, fields }];
});
const selected = ref(
    groups.flatMap((group) =>
        group.fields.filter((field) => ! field.reason).map((field) => field.id),
    ),
);
const edits = computed(() => {
    const result: NestedValues = {};

    for (const { site, fields } of groups) {
        for (const field of fields) {
            if (selected.value.includes(field.id)) {
                (result[site.id] ??= {})[field.key] = field.value;
            }
        }
    }

    return result;
});
const count = computed(() => selected.value.length + checked.value.length);
const changes = computed(() => {
    if (partial.value) {
        return selection.value?.changes ?? [];
    }

    const patch = patchEntry(entry, edits.value);

    return source.structure ? templateDiff(preview.entry!.source, patch.code) : patch.changes;
});
const disk = ref<string>();
const show = ref(steps.length > 1);
const width = ref(props.instance.width);
const widths = [...new Set([width.value, 390, 768, 1440])];
const ready = ref(false);
const visual = shallowRef<{ doc: string; fingerprint?: string }>();
const error = ref('');
const updated = shallowRef<UpdatedReview>();
const busyChecking = ref(false);
const staleSource = computed(() => sourceChanges.get(keyFor(source)));
const recovering = ref(false);
let requestId = 0;
let checking: Preview | undefined;
const snapshots = ref(false);

onScopeDispose(() => {
    requestId++;
});

function invalidate(snapshot?: string): void {
    requestId++;
    checking = undefined;
    selection.value = undefined;
    busyChecking.value = false;
    ready.value = false;
    recovering.value = true;
    disk.value ??= snapshot;
    updated.value = undefined;
    visual.value = undefined;
    error.value = '';
}

async function rebuild(): Promise<void> {
    const current = ++requestId;
    busyChecking.value = true;
    error.value = '';

    if (partial.value) {
        busyChecking.value = false;
        error.value = t('sourceChangedSubset');

        return;
    }

    try {
        const latest = await renderVite(preview.source, preview.isPage);

        if (requestId !== current) {
            return;
        }

        checking = latest;
        disk.value ??= latest.entry?.source;
        const plan = await reconcilePreview(
            props.page,
            props.layer,
            preview,
            entry,
            latest,
            edits.value,
        );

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
        if (! change && ! previous) {
            return;
        }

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

const proposal = computed(() => ({
    version: preview.version!,
    edits: edits.value,
    structure: source.structure && { ...source.structure, reviewed: previewFor(source)?.version },
}));
watch(width, () => {
    ready.value = false;
});
watch(
    [show, proposal, recovering, checked],
    ([enabled, input, staleReview, indices], _, cleanup) => {
        if (staleReview) {
            return;
        }

        ready.value = false;
        visual.value = undefined;
        error.value = '';

        selection.value = undefined;

        if (! enabled || ! count.value) {
            return;
        }

        let stale = false;
        const timer = window.setTimeout(async () => {
            try {
                if (partial.value) {
                    const result = await reviewOperations(
                        preview,
                        entry,
                        steps,
                        indices,
                        input.edits,
                    );

                    if (! stale) {
                        selection.value = result;
                        visual.value = result;
                    }

                    return;
                }

                const result = await reviewVite(
                    preview,
                    input,
                    patchEntry(entry, input.edits).code,
                );

                if (! stale) {
                    visual.value = result;
                }
            } catch (currentError) {
                if (stale) {
                    return;
                }

                if (currentError instanceof StaleFile) {
                    invalidate(currentError.disk);
                } else {
                    error.value = String(currentError);
                }
            }
        }, 180);
        cleanup(() => {
            stale = true;
            window.clearTimeout(timer);
        });
    },
);

async function apply(): Promise<void> {
    const plan = updated.value;
    const subset = selection.value;

    if (partial.value && (! subset || ! ready.value || recovering.value)) {
        return;
    }

    if (recovering.value && (! plan || ! ready.value || ! preview.writable)) {
        return;
    }

    if (! recovering.value && show.value && (! ready.value || ! visual.value)) {
        return;
    }

    try {
        const result = await renderVite(
            preview.source,
            preview.isPage,
            subset?.proposal ??
                plan?.proposal ?? {
                    ...proposal.value,
                    fingerprint: visual.value?.fingerprint,
                },
        );
        const pending =
            subset && rebaseOperations(subset.plan, subset.subset, result.entry!, entry);
        emit('applied', result, edits.value, plan?.positions, pending);
    } catch (failure) {
        if (failure instanceof StaleFile) {
            invalidate(failure.disk);

            if (partial.value) {
                error.value = t('sourceChangedSubset');
            }
        } else if (plan) {
            invalidate();
            throw failure;
        } else {
            throw failure;
        }
    }
}
</script>
<template>
  <ReviewDialog
    v-slot="{ busy }"
    :title="$t('reviewChanges')"
    :class="{ 'visual-review': show || recovering }"
    :recovery="recovering && !updated"
    :read-only="!preview.writable"
    :blocked="recovering ? !ready || !updated : show && (!ready || !visual)"
    :path="layer.name + ' · ' + source.path"
    :count="conflict || !changes.length ? 0 : count"
    :submit="apply"
    @close="emit('close')"
  >
    <div
      v-if="recovering"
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
        v-if="!partial && !busyChecking && !updated && !conflict"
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
              :width="width"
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
    <template v-if="!recovering">
      <div class="row review-tools">
        <ToolButton
          :disabled="busy || partial"
          :aria-pressed="show"
          @click="show = !show"
        >
          <Eye />{{ show ? 'Hide preview' : 'Preview selection' }}
        </ToolButton>
        <template v-if="show">
          <ToolButton
            v-for="size in widths"
            :key="size"
            :disabled="busy"
            :aria-pressed="width === size"
            @click="width = size"
          >
            {{ size }}
          </ToolButton>
        </template>
      </div>
      <div :class="{ 'review-grid': show }">
        <div class="review-fields">
          <div
            v-if="source.structure"
            class="group"
          >
            <strong>{{ $t('template') }}</strong>
            <label
              v-for="operation in operations"
              :key="operation.index"
              class="row choice"
            >
              <InputControl
                v-model="checked"
                variant="bare"
                type="checkbox"
                :value="operation.index"
                :disabled="busy"
                @change="show = true"
              />
              <span>{{ operation.index + 1 }}. {{ $t('operations.' + operation.kind) }}</span>
              <code>{{ operation.name }}</code>
            </label>
            <p class="muted mt-2">
              {{ $t('reviewDependencies') }}
            </p>
            <p
              v-if="conflict"
              class="error mt-2"
            >
              {{ conflict }}
            </p>
          </div>
          <div
            v-for="{ site, fields } of groups"
            :key="site.id"
            class="group"
          >
            <div class="row mb-2">
              <strong>{{ site.name }}</strong><span class="muted">{{ $t('line2') }} {{ site.line }}</span>
            </div>
            <label
              v-for="field in fields"
              :key="field.key"
              class="row choice"
            >
              <InputControl
                v-model="selected"
                variant="bare"
                type="checkbox"
                :value="field.id"
                :disabled="busy || !!field.reason"
              />
              <span>{{ field.label }}</span>
              <code class="grow break-all">{{ field.display }}</code>
              <span
                v-if="field.reason"
                class="muted"
              >{{ field.reason }}</span>
            </label>
          </div>
          <ReviewDiff :changes="changes" />
          <p
            v-if="!count"
            class="muted my-3"
          >
            {{ $t('selectAChangeToSeeTheDiffYou') }}
          </p>
        </div>
        <div
          v-if="show"
          class="visual-pane"
        >
          <p
            v-if="error"
            class="error"
          >
            {{ error }}
          </p>
          <p v-if="!error && !count">
            {{ $t('selectAChangeToPreviewIt') }}
          </p>
          <p v-if="!error && count && !visual">
            {{ $t('compilingSelection') }}
          </p>
          <ImpactFrame
            v-if="!error && changes.length && visual"
            :key="width"
            :label="$t('selectedChanges')"
            :width="width"
            :instance="instance"
            :component-preview="!preview.isPage"
            :doc="visual.doc"
            standalone
            @ready="ready = $event"
          />
          <p class="muted mt-2">
            {{ $t('canvasReviewInputs') }}
          </p>
        </div>
      </div>
    </template>
  </ReviewDialog>
</template>
<style scoped>
.visual-review {
    width: min(1200px, 94vw);
    max-height: 92dvh;
}
.review-tools {
    margin: 12px 0;
}
.review-tools button {
    border: 1px solid var(--edge);
}
.review-tools [aria-pressed='true'] {
    background: #222;
    color: white;
}
.review-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
    gap: 20px;
}
.visual-pane {
    background: #efeff0;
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

.group {
    border-top: 1px solid var(--edge);
    padding: 12px 0;
}
.choice {
    min-height: 30px;
    cursor: pointer;
    padding: 4px 6px;
    border-radius: 6px;
    gap: 12px;
}
.choice:hover {
    background: #f5f5f5;
}
.choice span:first-of-type {
    min-width: 100px;
}
.choice code {
    font-size: 12px;
    white-space: pre-wrap;
}
</style>
