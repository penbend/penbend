<script setup lang="ts">
import {
    Component as ComponentIcon,
    Hand,
    Moon,
    MousePointer2,
    Palette,
    PanelLeft,
    Search,
    Sun,
} from '@lucide/vue';

import { type Kind, names } from '../../core/model';
import { shortcut, Toolbar, ToolButton } from '../controls';
import { icons, options, shortcuts } from './tools';

defineProps<{ left: boolean; pan: boolean; drawing?: Kind; light: boolean }>();
const emit = defineEmits<{
    tool: [kind?: Kind];
    panel: [name: string];
    hand: [];
    palette: [];
    appearance: [];
}>();
</script>

<template>
  <Toolbar
    vertical
    :aria-label="$t('drawingTools')"
  >
    <ToolButton
      v-if="!left"
      variant="icon"
      :tooltip="$t('openDesignPanel')"
      @click="emit('panel', 'Design')"
    >
      <PanelLeft />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('selectV')"
      :active="!drawing && !pan"
      @click="emit('tool')"
    >
      <MousePointer2 />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('panHOrSpace')"
      :active="pan"
      @click="emit('hand')"
    >
      <Hand />
    </ToolButton>
    <hr>
    <ToolButton
      v-for="kind in options"
      :key="kind"
      variant="icon"
      :tooltip="names[kind] + ' (' + shortcuts[kind] + ')'"
      :active="drawing === kind && !pan"
      @click="emit('tool', kind)"
    >
      <component :is="icons[kind]" />
    </ToolButton>
    <hr>
    <ToolButton
      variant="icon"
      :tooltip="$t('searchShortcut', { shortcut: shortcut('⌘K') })"
      :aria-label="$t('commandPalette')"
      @click="emit('palette')"
    >
      <Search />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('components')"
      @click="emit('panel', 'Components')"
    >
      <ComponentIcon />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('theme')"
      @click="emit('panel', 'Theme')"
    >
      <Palette />
    </ToolButton>
    <slot />
    <ToolButton
      variant="icon"
      class="mt-auto"
      :tooltip="light ? $t('useDarkAppearance') : $t('useLightAppearance')"
      @click="emit('appearance')"
    >
      <Moon v-if="light" /><Sun v-if="!light" />
    </ToolButton>
  </Toolbar>
</template>
