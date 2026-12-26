<script setup lang="ts">
import { ArrowRight, Columns2, Monitor, Plus, Smartphone, Tablet, X } from '@lucide/vue';
import { computed, ref } from 'vue';

import { themeKey } from '../../core/model';
import { errorMessage } from '../../core/utilities';
import { DialogSurface, InputControl, SelectControl, ToolButton } from '../controls';
import { alternatives, resolveDraft } from './explore';
import PreviewFrame from './PreviewFrame.vue';

import type { Layer, Page } from '../../core/model';

const props = defineProps<{ page: Page; layer: Layer }>();
const emit = defineEmits<{ close: []; create: [name: string]; select: [id: string] }>();
const options = computed(() => alternatives(props.page, props.layer));
const current = options.value.find(
    (currentLayer) =>
        currentLayer.id === props.layer.id ||
        (currentLayer.linked && currentLayer.linked === props.layer.linked),
)!;
const selected = ref([options.value.find((layer) => layer !== current)?.id ?? '', current.id]);
const name = ref('');
const duplicate = computed(() =>
    options.value.some((layer) => layer.name.toLowerCase() === name.value.trim().toLowerCase()),
);
const sizes = [
    { icon: Smartphone, width: 390 },
    { icon: Tablet, width: 768 },
    { icon: Monitor, width: 1440 },
];
const width = ref(props.layer.w);
const colors = computed(() =>
    props.layer.source?.vite ? props.page.viteTokens?.[themeKey(props.layer.source)] : undefined,
);
const panels = computed(() =>
    selected.value.map((id) => {
        const layer = options.value.find((layer) => layer.id === id);

        try {
            const source = layer?.source ?? props.layer.source!;

            return { id, layer, display: resolveDraft(source, ! id) };
        } catch (currentError) {
            return { id, error: errorMessage(currentError) };
        }
    }),
);

function create(): void {
    if (name.value.trim() && ! duplicate.value) {
        emit('create', name.value.trim());
    }
}
</script>
<template>
  <DialogSurface
    modal
    class="comparison"
    :aria-label="$t('compareDrafts')"
    @cancel.prevent="$emit('close')"
  >
    <div class="bar">
      <Columns2 /><strong>{{ $t('compareDrafts') }}</strong><span class="filename">{{ layer.source?.path }}</span><ToolButton
        :aria-label="$t('closeComparison')"
        @click="$emit('close')"
      >
        <X />
      </ToolButton>
    </div>
    <div class="workspace drafts">
      <div class="controls">
        <div class="size">
          <ToolButton
            v-for="size in sizes"
            :key="size.width"
            :aria-pressed="width === size.width"
            @click="width = size.width"
          >
            <component :is="size.icon" />{{ size.width }}
          </ToolButton>
        </div>
        <ToolButton
          v-if="!sizes.some((s) => s.width === layer.w)"
          :aria-pressed="width === layer.w"
          @click="width = layer.w"
        >
          {{ $t('canvas') }} {{ layer.w }} {{ $t('px') }}
        </ToolButton>
        <span class="muted">{{ $t('sameWidthOnBothSides') }}</span>
      </div>
      <div class="stage">
        <div class="pair">
          <div
            v-for="(side, i) in panels"
            :key="i"
            class="side"
          >
            <div class="choose">
              <SelectControl
                v-model="selected[i]"
                variant="bare"
                :aria-label="i ? $t('rightDraft') : $t('leftDraft')"
              >
                <option value="">
                  {{ $t('loadedSource') }}
                </option>
                <option
                  v-for="(n, k) in options"
                  :key="n.id"
                  :value="n.id"
                >
                  {{ n.name
                  }}{{
                    options.filter((other) => other.name === n.name).length > 1
                      ? ' · ' + (k + 1)
                      : ''
                  }}
                </option>
              </SelectControl>
              <ToolButton
                v-if="side.id"
                @click="emit('select', side.id)"
              >
                {{ $t('editOnCanvas') }} <ArrowRight />
              </ToolButton>
            </div>
            <p
              v-if="side.error"
              class="problem"
            >
              {{ side.error }}
            </p>
            <PreviewFrame
              v-if="! (side.error) && (side.display)"
              :key="side.id + '-' + width"
              :label="side.layer?.name ?? 'Loaded source'"
              :width="width"
              :colors="side.id ? colors : undefined"
              v-bind="side.display"
            />
          </div>
        </div>
      </div>
      <footer>
        <form @submit.prevent="create">
          <InputControl
            v-model="name"
            :aria-label="$t('explorationName')"
            maxlength="60"
            :placeholder="$t('nameANewExploration')"
          />
          <ToolButton
            type="submit"
            variant="primary"
            :disabled="!name.trim() || duplicate"
          >
            <Plus />{{ $t('newExploration') }}
          </ToolButton>
          <span
            v-if="duplicate"
            class="problem"
          >{{ $t('nameAlreadyInUse') }}</span>
          <span v-if="! (duplicate)">{{ $t('independentCopyOf') }} {{ layer.name }} {{ $t('at') }} {{ layer.w }} {{ $t('pxThemeColorsStayShared') }}</span>
        </form>
      </footer>
    </div>
  </DialogSurface>
</template>
<style scoped src="./compare.css"></style>
<style scoped>
.drafts {
    flex: 1;
}
.choose,
form {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}
.choose {
    margin-bottom: 14px;
    justify-content: space-between;
}
.choose select {
    flex: 1;
    background: var(--chrome);
}
.side {
    min-width: 0;
}
form input {
    width: 205px;
}
</style>
