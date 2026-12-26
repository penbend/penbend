<script setup lang="ts">
import { computed, inject, shallowRef, watch } from 'vue';

import { isGoogleFont } from '../../core/googleFonts';
import { family } from '../../core/typography';
import { SearchSelect } from '../controls';
import { showFont } from './google';
import { chosenFonts } from './preview';
import { choices, type FontOption, projectFonts } from './project';

const props = defineProps<{ label: string; value?: string; inherited?: boolean }>();
const emit = defineEmits<{ select: [value: string]; preview: [value?: string] }>();
const project = inject(projectFonts);
const chosen = inject(chosenFonts);
const current = computed(() => family(props.value ?? '').replace(/^var\((--[\w-]+)\)$/, '$1'));
const visible = shallowRef<FontOption[]>([]);

function select(font: FontOption, preview = false): void {
    if (! font.embedded && isGoogleFont(font.name)) {
        chosen?.set(font.name, chosen.get(font.name) ?? []);
    }

    if (preview) {
        emit('preview', font.value);
    } else {
        emit('select', font.value);
    }
}

watch(visible, (fonts, _, cleanup) => {
    if (! fonts.length) {
        return;
    }

    const timer = window.setTimeout(() => {
        for (const font of fonts) {
            if (! font.embedded) {
                showFont(font.name, 400, false);
            }
        }
    }, 90);
    cleanup(() => clearTimeout(timer));
});
</script>

<template>
  <SearchSelect
    :label="label"
    :data-tooltip="value"
    :class="{ inherited }"
    :current="current || $t('inheritedRule')"
    :placeholder="$t('searchFonts')"
    :empty="$t('noMatchingFonts')"
    :options="() => choices(project ?? [])"
    :keywords="font => font.sample"
    @preview="font => font ? select(font, true) : emit('preview')"
    @select="select"
    @visible="visible = $event"
  >
    <template #default="{ option }">
      <span
        class="truncate text-[15px]"
        :style="{ fontFamily: option.sample }"
      >{{ option.name }}</span>
    </template>
  </SearchSelect>
</template>
