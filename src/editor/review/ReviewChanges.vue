<script setup lang="ts">
import { Eye } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';

import { type NestedValues, patchEntry, targets } from '../../frameworks/vue/nested';
import { templateDiff } from '../../frameworks/vue/structure';
import { InputControl, ToolButton } from '../../ui';
import { templateConflict } from '../interactions/rebase';
import ImpactFrame from '../preview/ImpactFrame.vue';
import { keyFor, type Preview, previewFor, previews } from '../preview/session';
import { renderVite, reviewVite, StaleFile } from '../preview/vite';
import ConflictView from './ConflictView.vue';
import ReviewDialog from './ReviewDialog.vue';

import type { Layer, Page } from '../../core/model';
import type { ReviewFrame } from './reviewFrame';

const props = defineProps<{ layer: Layer; page: Page; instance: ReviewFrame }>();
const emit = defineEmits<{ close: []; applied: [preview: Preview, edits: NestedValues] }>();
const source = props.layer.source!;
const preview = previews.get(keyFor(source))!;
const entry = previewFor(source)!.entry!;
const steps = source.structure?.steps ?? [];
const [first] = steps;
const templateLabel =
    steps.length === 1 && first.kind === 'duplicate'
        ? 'Duplicate ' +
          (targets(preview.entry!).find((site) => site.id === first.id)?.name ?? 'layer')
        : steps.length + ' ' + (steps.length === 1 ? 'operation' : 'operations');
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
            site.props?.[key] === typeof value;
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
const changes = computed(() => {
    const patch = patchEntry(entry, edits.value);

    return source.structure ? templateDiff(preview.entry!.source, patch.code) : patch.changes;
});
const disk = ref<string>();
const show = ref(false);
const width = ref(props.instance.width);
const widths = [...new Set([width.value, 390, 768, 1440])];
const ready = ref(false);
const visual = shallowRef<Awaited<ReturnType<typeof reviewVite>>>();
const error = ref('');
const proposal = computed(() => ({
    version: preview.version!,
    edits: edits.value,
    structure: source.structure && { ...source.structure, reviewed: previewFor(source)?.version },
}));
watch(width, () => {
    ready.value = false;
});
watch([show, proposal], ([enabled, input], _, cleanup) => {
    ready.value = false;
    visual.value = undefined;
    error.value = '';

    if (! enabled || ! changes.value.length) {
        return;
    }

    let stale = false;
    const timer = window.setTimeout(async () => {
        try {
            const result = await reviewVite(preview, input, patchEntry(entry, input.edits).code);

            if (! stale) {
                visual.value = result;
            }
        } catch (currentError) {
            if (stale) {
                return;
            }

            if (currentError instanceof StaleFile) {
                disk.value = currentError.disk;
            } else {
                error.value = String(currentError);
            }
        }
    }, 180);
    cleanup(() => {
        stale = true;
        window.clearTimeout(timer);
    });
});

async function apply(): Promise<void> {
    if (show.value && (! ready.value || ! visual.value)) {
        return;
    }

    try {
        const result = await renderVite(preview.source, preview.isPage, {
            ...proposal.value,
            fingerprint: visual.value?.fingerprint,
        });
        emit('applied', result, edits.value);
    } catch (error) {
        if (error instanceof StaleFile) {
            disk.value = error.disk;
        } else {
            throw error;
        }
    }
}
</script>
<template>
  <ReviewDialog
    v-slot="{ busy }"
    :title="$t('reviewChanges')"
    :class="{ 'visual-review': show || disk !== undefined }"
    :recovery="disk !== undefined"
    :blocked="show && (!ready || !visual)"
    :path="layer.name + ' · ' + source.path"
    :count="conflict || !changes.length ? 0 : selected.length + (source.structure ? 1 : 0)"
    :submit="apply"
    @close="emit('close')"
  >
    <ConflictView
      v-if="disk !== undefined"
      :loaded="preview.entry!.source"
      :disk="disk"
      :proposed="patchEntry(entry, edits).code"
      :draft="patchEntry(entry, source.nested ?? {}).code"
      :path="source.path"
    />
    <template v-if="! (disk !== undefined)">
      <div class="row review-tools">
        <ToolButton
          :disabled="busy"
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
            <strong>{{ $t('template') }} {{ templateLabel }}</strong>
            <p class="muted mt-2">
              {{ $t('templateChangesApplyTogetherSelectAnyAdditionalText') }}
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
          <div
            v-for="change in changes"
            :key="change.id"
            class="diff my-3"
          >
            <div class="muted">
              {{ $t('line2') }} {{ change.line }}
            </div>
            <pre
              v-if="change.before"
              class="removed"
            >{{ $t('subtract') }} {{ change.before }}</pre>
            <pre
              v-if="change.after"
              class="added"
            >+ {{ change.after }}</pre>
          </div>
          <p
            v-if="!selected.length && !source.structure"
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
          <p v-if="! (error) && (!changes.length)">
            {{ $t('selectAChangeToPreviewIt') }}
          </p>
          <p v-if="! (error) && ! (!changes.length) && (!visual)">
            {{ $t('compilingSelection') }}
          </p>
          <ImpactFrame
            v-if="! (error) && ! (!changes.length) && ! (!visual)"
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
