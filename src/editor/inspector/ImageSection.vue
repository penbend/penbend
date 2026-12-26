<script setup lang="ts">
import { Image, Maximize2 } from '@lucide/vue';
import { computed, nextTick, ref, useTemplateRef } from 'vue';

import { fits } from '../../core/elementStyle';
import { ratioOf, ratios, readPosition, sameRatio } from '../../core/imageSize';
import {
    AlignmentGrid,
    InputControl,
    MetricField,
    PanelSection,
    SelectControl,
    ToolButton,
} from '../controls';
import { type StyleEmits, useStyleFields } from './useStyleFields';

import type { Size } from '../../core/imageSize';
import type { Styles } from './appearance';

// The picture of a layer. The file stays the same: each choice is normal CSS or HTML.
const props = defineProps<{
    values: Styles;
    changed?: object;
    name: string;
    url?: string;
    // The size of the file, and the size on the canvas or the page.
    natural?: Size;
    box: Size;
    // The ratio that the layer keeps when its width changes.
    ratio?: number;
    alt?: string;
    // The code chooses the text.
    fixedAlt?: boolean;
    replaceable?: boolean;
}>();
const emit = defineEmits<
    StyleEmits & {
        choose: [];
        alt: [text?: string];
        resize: [natural: Size];
        // Without a ratio, the width and the height are free.
        ratio: [value?: string];
    }
>();
const fields = useStyleFields(emit);

const loaded = ref<{ url: string; size?: Size }>();
const describing = ref(false);
const description = useTemplateRef<{ $el: HTMLInputElement }>('description');
const natural = computed(() => {
    return props.natural ?? (loaded.value?.url === props.url ? loaded.value?.size : undefined);
});
const broken = computed(
    () => ! props.url || (loaded.value?.url === props.url && ! loaded.value.size),
);
const fit = computed(() => props.values['object-fit'] ?? 'fill');
const position = computed(
    () => readPosition(props.values['object-position'] ?? 'center') ?? [50, 50],
);
const point = computed(() => {
    const [column, row] = position.value.map((place) => [0, 50, 100].indexOf(place));

    return column < 0 || row < 0 ? -1 : row * 3 + column;
});
const ratio = computed(() => {
    const current = props.ratio;

    if (! current) {
        return 'free';
    }

    if (natural.value && sameRatio(current, natural.value.w / natural.value.h)) {
        return 'original';
    }

    return ratios.find((name) => sameRatio(current, ratioOf(name))) ?? 'custom';
});
const decorative = computed(() => props.alt === '' && ! describing.value);

function load(event: Event): void {
    const { naturalWidth: w, naturalHeight: h } = event.target as HTMLImageElement;
    loaded.value = { url: props.url!, size: w && h ? { w, h } : undefined };
}

function chooseRatio(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const { w, h } = natural.value ?? props.box;

    if (value === 'free') {
        emit('ratio');
    } else {
        emit('ratio', value === 'original' ? w + ' / ' + h : value);
    }
}

function decorate(event: Event): void {
    describing.value = ! (event.target as HTMLInputElement).checked;

    if (describing.value) {
        void nextTick(() => description.value?.$el.focus());
    } else {
        emit('alt', '');
    }
}

function describe(event: Event): void {
    describing.value = false;
    emit('alt', (event.target as HTMLInputElement).value.trim());
}
</script>

<template>
  <PanelSection
    :label="$t('image')"
    :changed="['object-fit', 'object-position', 'aspect-ratio', 'alt'].some((key) => key in (changed ?? {}))"
    @reset="emit('edit', { 'object-fit': undefined, 'object-position': undefined, 'aspect-ratio': undefined, alt: undefined })"
  >
    <div class="row file">
      <span class="picture-thumb">
        <img
          v-if="!broken || !loaded"
          :key="url"
          :src="url"
          alt=""
          @load="load"
          @error="loaded = { url: url! }"
        >
        <Image v-if="broken" />
      </span>
      <span class="grow min-w-0">
        <strong
          class="truncate"
          :data-tooltip="name"
        >{{ name }}</strong>
        <small v-if="natural">{{ natural.w }} × {{ natural.h }}</small>
      </span>
      <ToolButton
        v-if="replaceable"
        class="replace"
        @click="emit('choose')"
      >
        {{ $t('replace') }}
      </ToolButton>
    </div>
    <div class="frame-alignment">
      <AlignmentGrid
        :active="point"
        :label="$t('imagePosition')"
        @place="emit('edit', { 'object-position': ($event % 3) * 50 + '% ' + Math.floor($event / 3) * 50 + '%' })"
      />
      <label class="prop">{{ $t('imageFit') }}<SelectControl
        :aria-label="$t('imageFit')"
        :value="fit"
        @change="emit('edit', { 'object-fit': ($event.target as HTMLSelectElement).value })"
      >
        <option
          v-for="choice in fits.filter((value) => value !== 'scale-down' || fit === value)"
          :key="choice"
          :value="choice"
        >{{ $t('fitNames.' + choice) }}</option>
      </SelectControl></label>
      <div class="pair">
        <MetricField
          v-for="(axis, index) in ['X', 'Y']"
          :key="axis"
          :label="$t('imagePositionOf', { axis })"
          :short="axis"
          :min="-999"
          :max="999"
          unit="%"
          :value="position[index]"
          v-on="fields.number((value) => ({ 'object-position': position.map((old, at) => (at === index ? value : old) + '%').join(' ') }))"
        />
      </div>
    </div>
    <div class="row">
      <SelectControl
        class="grow"
        :aria-label="$t('imageRatio')"
        :data-tooltip="$t('imageRatio')"
        :value="ratio"
        @change="chooseRatio"
      >
        <option value="free">
          {{ $t('freeRatio') }}
        </option>
        <option
          v-if="ratio === 'custom'"
          value="custom"
          disabled
        >
          {{ $t('customRatio') }}
        </option>
        <option value="original">
          {{ $t('originalRatio') }}
        </option>
        <option
          v-for="choice in ratios"
          :key="choice"
          :value="choice"
        >
          {{ choice.replace(' / ', ':') }}
        </option>
      </SelectControl>
      <ToolButton
        variant="icon"
        :disabled="!natural || (box.w === natural.w && box.h === natural.h)"
        :tooltip="$t('resetSize')"
        @click="emit('resize', natural!)"
      >
        <Maximize2 />
      </ToolButton>
    </div>
    <label class="prop">{{ $t('altText') }}<InputControl
      ref="description"
      :aria-label="$t('altText')"
      :disabled="fixedAlt || decorative"
      :placeholder="$t(fixedAlt ? 'altFromCode' : 'altHint')"
      :value="alt ?? ''"
      maxlength="2000"
      @change="describe"
      @keydown.enter="($event.target as HTMLInputElement).blur()"
    /></label>
    <label
      v-if="!fixedAlt"
      class="row decorative"
    >
      <InputControl
        variant="bare"
        type="checkbox"
        :checked="decorative"
        @change="decorate"
      />{{ $t('decorative') }}
    </label>
    <slot />
  </PanelSection>
</template>

<style scoped>
.file {
    gap: 9px;
}
.file strong {
    display: block;
    font-weight: normal;
}
.file small {
    color: var(--subtle-ui);
}
.picture-thumb {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    overflow: hidden;
    border-radius: 4px;
    background: repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0 / 8px 8px;
}
.picture-thumb img {
    width: 100%;
    height: 100%;
    object-fit: contain;
}
.replace {
    background: var(--surface);
}
.decorative {
    cursor: pointer;
}
</style>
