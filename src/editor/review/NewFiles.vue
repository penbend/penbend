<script setup lang="ts">
import { ArrowLeft, ArrowRight, FilePlus2, X } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { unusedNames } from '../../core/creationDrafts';
import { copy } from '../../core/model';
import { errorMessage } from '../../core/utilities';
import { DialogSurface, SelectControl, ToolButton } from '../controls';
import { type CreationPlan as Plan, planCreation, recoverFiles } from '../preview/vite';
import ImageFiles from './_ImageFiles.vue';
import NewFilesForm from './_NewFilesForm.vue';
import NewFilesPreview from './_NewFilesPreview.vue';
import NewFilesToolbar from './_NewFilesToolbar.vue';
import { type CreationContext, useCreationForm } from './useCreationForm';
import { useCreationVersions } from './useCreationVersions';
import { useReviewFrames } from './useReviewFrames';

import type { Creation } from '../../core/creation';

const { t } = useI18n();
const props = defineProps<CreationContext>();
const emit = defineEmits<{
    close: [];
    recovered: [finished: boolean];
    created: [plan: Plan, design: Creation];
}>();
const project = props.catalog;
const pending = project.pending;
const labels = {
    created: 'Created',
    ready: 'Ready to create',
    missing: 'Missing',
    conflict: 'Changed outside Penbend',
};
const canFinish = pending?.files.every(
    (file) => file.state === 'ready' || file.state === 'created',
);

async function recover(operation: 'finish' | 'release'): Promise<void> {
    if (busy.value || ! pending) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        const result = await recoverFiles(project, operation);

        if (result.finished) {
            try {
                localStorage.removeItem(storageKey);
            } catch {
                /* Browser storage is optional. */
            }
        }

        emit('recovered', result.finished);
    } catch (error) {
        failure.value = errorMessage(error);
    } finally {
        busy.value = false;
    }
}

const busy = ref(false);
const failure = ref('');
const draft = useCreationForm(props, failure);
const { design, restored, reset, storageKey, reactProject, paths, problem } = draft;
const { draftProblem } = draft.target;
const reviewed = shallowRef<Creation>();
const versions = useCreationVersions(draft.baseKey + '.options', reviewed, failure);
const { options, selectedOption, option, currentName, forget } = versions;
const confirming = ref(false);
const sourceView = ref(false);
const comparing = shallowRef<{ plan: Plan; name: string; design: Creation }>();
const savedPage = ref(false);
const showCreationActions = computed(() => ! pending && ! savedPage.value && ! comparing.value);
const confirmingInsertion = computed(() => confirming.value && !! reviewed.value?.insert);
const comparison = computed(() => {
    const preview = file.value?.preview;

    if (! preview) {
        return;
    }

    if (savedPage.value && preview.isPage && plan.value?.baseline) {
        return [
            { label: t('savedPage'), doc: plan.value.baseline },
            {
                label: t('withName', {
                    name: reviewed.value?.component?.split('/').at(-1)?.slice(0, -4),
                }),
                doc: preview.document,
            },
        ];
    }

    const other = comparing.value?.plan.files.find(
        (file) => file.preview.isPage === preview.isPage,
    );

    if (comparing.value && other) {
        return [
            { label: currentName.value, doc: preview.document },
            { label: comparing.value.name, doc: other.preview.document },
        ];
    }

    return undefined;
});

function compareSavedPage(): void {
    confirming.value = false;
    resetFrames();
    savedPage.value = true;
}

function load(creation: Creation): void {
    draft.load(creation);
    selectedOption.value = '';
}

async function compare(): Promise<void> {
    if (busy.value || ! option.value) {
        return;
    }

    confirming.value = false;
    busy.value = true;
    failure.value = '';

    try {
        const { name, design: creation } = option.value;
        const design = unusedNames(creation, paths);

        if (design.insert && draftProblem(design.insert.path)) {
            throw new Error(draftProblem(design.insert.path));
        }

        const plan = await planCreation(project, design);
        resetFrames();
        comparing.value = { plan, name, design };
    } catch (error) {
        failure.value = errorMessage(error);
    } finally {
        busy.value = false;
    }
}

function useAlternative(): void {
    const other = comparing.value;

    if (! other) {
        return;
    }

    if (
        ! options.value.some(
            (option) => JSON.stringify(option.design) === JSON.stringify(reviewed.value),
        )
    ) {
        failure.value = 'Save the current draft before switching versions.';

        return;
    }

    load(other.design);
    reviewed.value = other.design;
    plan.value = other.plan;
    resetFrames();
    comparing.value = undefined;
}

const plan = shallowRef<Plan>();
const active = ref(0);
const width = ref(768);
const file = computed(() => plan.value?.files[active.value]);
const count = computed(() => plan.value?.files.length ?? 0);
const {
    allReady,
    waiting,
    failed,
    report,
    reset: resetFrames,
} = useReviewFrames(() => plan.value?.files.map((created) => created.path));

function close(): void {
    if (! busy.value) {
        emit('close');
    }
}

watch([active, width, plan], () => {
    confirming.value = false;
    sourceView.value = false;
});
watch([active, plan], () => {
    savedPage.value = false;
});
watch(width, () => {
    resetFrames();
});

async function review(): Promise<void> {
    if (problem.value || busy.value) {
        return;
    }

    busy.value = true;
    failure.value = '';

    try {
        const spec = copy(design.value);
        const result = await planCreation(project, spec);
        selectedOption.value = '';
        reviewed.value = spec;
        active.value = result.files.length - 1;
        resetFrames();
        plan.value = result;
    } catch (error) {
        failure.value = errorMessage(error);
    } finally {
        busy.value = false;
    }
}

function showSource(): void {
    savedPage.value = false;
    comparing.value = undefined;
    failure.value = '';
}

function back(): void {
    if (busy.value) {
        return;
    }

    comparing.value = undefined;
    plan.value = undefined;
    failure.value = '';
}

async function create(): Promise<void> {
    if (comparison.value) {
        return;
    }

    if (busy.value || ! plan.value?.writable || ! reviewed.value || ! allReady.value) {
        return;
    }

    if (reviewed.value.insert) {
        const reason = draftProblem(reviewed.value.insert.path);

        if (reason) {
            failure.value = reason;

            return;
        }

        if (! confirming.value) {
            confirming.value = true;

            return;
        }

        confirming.value = false;
    }

    busy.value = true;
    failure.value = '';

    try {
        const result = await planCreation(project, reviewed.value, plan.value.fingerprint);

        try {
            localStorage.removeItem(storageKey);
        } catch {
            /* Browser storage is optional. */
        }

        emit('created', result, reviewed.value);
    } catch (error) {
        failure.value = errorMessage(error);
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <DialogSurface
    modal
    class="new-files"
    :class="{ reviewing: plan }"
    aria-labelledby="create-heading"
    @cancel.prevent="close"
  >
    <header>
      <FilePlus2 />
      <h2 id="create-heading">
        {{
          pending
            ? 'Interrupted creation'
            : plan
              ? reviewed?.insert
                ? 'Review insertion'
                : 'Review new files'
              : reactProject ? 'New React files' : 'New Vue files'
        }}
      </h2>
      <span class="muted">{{ project.name }}</span><ToolButton
        :aria-label="$t('closeNewFiles')"
        :disabled="busy"
        @click="close"
      >
        <X />
      </ToolButton>
    </header>
    <div
      v-if="pending"
      class="settings"
    >
      <p>
        {{ $t('creationStoppedBeforeTheEditorConfirmedTheFull') }}
      </p>
      <div
        v-for="f in pending.files"
        :key="f.path"
        class="recovery-file"
      >
        <code>{{ f.path }}</code><span
          :class="{ error: f.state === 'conflict' || f.state === 'missing' }"
        >{{ labels[f.state] }}</span>
      </div>
      <p :class="canFinish ? 'muted' : 'error'">
        {{
          canFinish
            ? 'Finish checks the original review and creates only missing files.'
            : 'A file is missing or changed. Check the project before starting a new review.'
        }}
      </p>
      <p class="muted">
        {{ $t('releaseRemovesTheRecoveryRecordAndUnusedStaging') }}
      </p>
      <p
        v-if="!project.writable"
        class="error"
      >
        {{ $t('reconnectWithWritesEnabledToRecover') }}
      </p>
    </div>
    <div
      v-if="!pending && !plan"
      class="settings"
    >
      <div
        v-if="restored"
        class="row justify-between"
      >
        <span class="muted">{{ $t('restoredYourLastDraft') }}</span><ToolButton @click="reset">
          {{ $t('startOver') }}
        </ToolButton>
      </div>
      <div
        v-if="options.length"
        class="versions"
      >
        <SelectControl
          v-model="selectedOption"
          variant="bare"
          :aria-label="$t('savedVersions')"
          :disabled="busy"
        >
          <option value="">
            {{ $t('savedVersions2') }}{{ options.length }})
          </option>
          <option
            v-for="o in options"
            :key="o.name"
            :value="o.name"
          >
            {{ o.name }}
          </option>
        </SelectControl>
        <ToolButton
          :disabled="busy || !option"
          @click="option && load(option.design)"
        >
          {{ $t('loadCopy') }}
        </ToolButton>
        <ToolButton
          v-if="option"
          :disabled="busy"
          @click="forget"
        >
          {{ $t('delete') }}
        </ToolButton>
      </div>
      <NewFilesForm
        :draft="draft"
        :busy="busy"
        :project-name="project.name"
      />
    </div>
    <template v-if="!pending && plan && file">
      <NewFilesToolbar
        v-model:active="active"
        :versions="versions"
        :plan="plan"
        :busy="busy"
        :comparison="!!comparison"
        :all-ready="allReady"
        @compare="compare"
        @compare-saved-page="compareSavedPage"
        @show-source="showSource"
      />
      <NewFilesPreview
        v-model:width="width"
        v-model:source-view="sourceView"
        :active="active"
        :files="plan.files"
        :comparison="comparison"
        @ready="report"
      />
      <p
        v-if="savedPage"
        class="note muted"
      >
        {{ $t('bothPreviewsUseTheStylesAndDefaultProps') }}
      </p>
      <p
        v-if="! (savedPage) && (comparing)"
        class="note muted"
      >
        {{ $t('bothVersionsUseTheCurrentProjectChooseA') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && (reviewed?.insert && plan.writable)"
        class="note muted"
      >
        {{ $t('create') }} {{ reviewed.component?.split('/').at(-1) }} {{ $t('andUpdate') }} {{ reviewed.insert.path }}{{ $t('thePreviewUsesSavedStylesAndDefaultProps') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && ! (reviewed?.insert && plan.writable) && (plan.writable)"
        class="note muted"
      >
        {{ $t('createAdds') }} {{ count === 1 ? 'this file' : 'both files' }} {{ $t('to') }} {{ project.name }} {{ $t('andPlaces') }} {{ count === 1 ? 'it' : 'them' }} {{ $t('onTheCanvasAFileBasedRouterMay') }}
      </p>
      <p
        v-if="! (savedPage) && ! (comparing) && ! (reviewed?.insert && plan.writable) && ! (plan.writable)"
        class="note muted"
      >
        {{ $t('readOnlyProjectYouCanDownloadEachProposed') }}
      </p>
      <div
        v-if="!comparison && plan.images.length"
        class="note muted"
      >
        {{ $t('newImages') }}
        <ImageFiles
          :paths="plan.images"
          :project="project.id"
          @moved="review"
        />
      </div>
    </template>
    <p
      v-if="failure"
      class="error notice"
      role="alert"
    >
      {{ failure }}
    </p>
    <footer v-if="pending">
      <ToolButton
        :disabled="busy"
        @click="close"
      >
        {{ $t('close') }}
      </ToolButton>
      <ToolButton
        :disabled="busy || !project.writable"
        @click="recover('release')"
      >
        {{ $t('release') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="busy || !project.writable || !canFinish"
        @click="recover('finish')"
      >
        {{ busy ? 'Checking…' : 'Finish creation' }}
      </ToolButton>
    </footer>
    <footer v-if="!pending && savedPage">
      <ToolButton @click="back">
        <ArrowLeft />{{ $t('editDetails') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        @click="showSource"
      >
        {{ $t('reviewChanges') }}<ArrowRight />
      </ToolButton>
    </footer>
    <footer v-if="!pending && !savedPage && comparing">
      <ToolButton @click="showSource">
        {{ $t('keep') }} {{ currentName }}
      </ToolButton>
      <ToolButton
        variant="primary"
        @click="useAlternative"
      >
        {{ $t('review') }} {{ comparing.name }}
      </ToolButton>
    </footer>
    <footer v-if="showCreationActions && confirmingInsertion">
      <ToolButton @click="confirming = false">
        {{ $t('cancel') }}
      </ToolButton>
      <span class="muted">{{ $t('updateTheExistingPageOnDiskAndClear') }}</span>
      <ToolButton
        variant="primary"
        :disabled="busy || !allReady"
        @click="create"
      >
        {{ $t('confirmInsertion') }}
      </ToolButton>
    </footer>
    <footer v-if="showCreationActions && !confirmingInsertion">
      <ToolButton
        :disabled="busy"
        @click="plan ? back() : close()"
      >
        <ArrowLeft v-if="plan" />{{ plan ? 'Edit details' : 'Close' }}
      </ToolButton>
      <span
        v-if="plan && !allReady && !busy"
        role="status"
        class="muted"
      >{{ $t('waitingFor') }} {{ waiting }}</span>
      <span
        v-if="plan && allReady && failed && !busy"
        role="status"
        class="problem"
      >{{ $t('previewsFailed', { files: failed }) }}</span>
      <span
        v-if="busy"
        class="muted"
      >{{
        plan ? 'Rechecking files…' : 'Compiling previews…'
      }}</span>
      <ToolButton
        v-if="!plan"
        variant="primary"
        :disabled="busy || !!problem"
        @click="review"
      >
        {{ $t('buildReview') }}<ArrowRight />
      </ToolButton>
      <ToolButton
        v-if="plan?.writable"
        variant="primary"
        :disabled="busy || !allReady"
        @click="create"
      >
        <template v-if="reviewed?.insert">
          {{ $t('createAndInsert') }}
        </template>
        <template v-if="!reviewed?.insert">
          {{ $t('create') }} {{ count }} {{ count === 1 ? 'file' : 'files' }}
        </template>
      </ToolButton>
    </footer>
  </DialogSurface>
</template>
<style scoped>
.new-files {
    padding: 0;
    width: min(510px, 95vw);
    max-width: 95vw;
    max-height: 94dvh;
}
.new-files[open] {
    display: flex;
    flex-direction: column;
}
.reviewing {
    width: min(1200px, 96vw);
    height: min(820px, 93dvh);
}
header,
footer {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding: 13px 20px;
    flex-wrap: wrap;
}
header {
    border-bottom: 1px solid var(--edge);
}
h2 {
    font-size: 16px;
    font-weight: 600;
}
header button {
    margin-left: auto;
}
.settings {
    display: grid;
    gap: 17px;
    padding: 20px;
    overflow: auto;
    min-height: 0;
}
.recovery-file {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    background: var(--surface);
    padding: 12px;
    gap: 8px;
    border-radius: 6px;
    overflow-wrap: anywhere;
}
select {
    color: var(--ink-ui);
    border-radius: 6px;
    border: 1px solid var(--divider);
    background: var(--chrome);
    font-size: 13px;
    min-height: 34px;
    padding: 6px 9px;
    width: 100%;
    min-width: 0;
}
.versions {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
.versions button {
    white-space: nowrap;
    flex-shrink: 0;
}
.note,
.notice {
    padding: 12px 20px;
}
.notice {
    overflow: auto;
    max-height: 115px;
    overflow-wrap: anywhere;
}
footer {
    border-top: 1px solid var(--edge);
}
footer button:first-child {
    margin-right: auto;
}
</style>
