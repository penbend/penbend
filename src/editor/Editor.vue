<script setup lang="ts">
import { useTemplateRef } from 'vue';

import ImagePicker from './assets/ImagePicker.vue';
import Canvas from './canvas/Canvas.vue';
import { CommandMenu, Hints, Splash } from './controls';
import HostSlot from './HostSlot.vue';
import Inspector from './inspector/Inspector.vue';
import Review from './review/Review.vue';
import ImportPages from './sidebar/ImportPages.vue';
import Sidebar from './sidebar/Sidebar.vue';
import DrawingTools from './toolbar/DrawingTools.vue';
import { useEditor } from './useEditor';
import { useOpening } from './useOpening';

interface EditorProps {
    browseProject?: boolean;
}

const startup = defineProps<EditorProps>();
const emit = defineEmits<{ reopen: [] }>();
const sidebar = useTemplateRef('sidebar');
const editor = useEditor(
    () => emit('reopen'),
    () => sidebar.value?.rename(),
    startup.browseProject,
);
const opening = useOpening();
const {
    canvas,
    templateEditing,
    projectFiles,
    images,
    text,
    commands,
    light,
    frameDrop,
    openTab,
    toggleAppearance,
    pageImport,
} = editor;
const { drawing, hand, point, pan, left, tool, wheel } = canvas;
const { drag, pointerDown } = templateEditing;
const { doubleClick } = text;
const { menu, actions, palette, context: showContext } = commands;

function drop(event: DragEvent): void {
    if (! images.drop(event)) {
        projectFiles.drop(event);
    }
}
</script>
<template>
  <Hints
    class="studio"
    :data-appearance="light ? 'light' : 'dark'"
  >
    <CommandMenu
      v-if="menu"
      :menu="menu"
      :actions="actions"
      @close="menu = undefined"
    />
    <Sidebar
      ref="sidebar"
      :editor="editor"
    />
    <DrawingTools
      :left="left"
      :pan="pan"
      :drawing="drawing"
      :light="light"
      @tool="tool"
      @panel="openTab"
      @hand="hand = true"
      @palette="palette"
      @appearance="toggleAppearance"
    >
      <HostSlot
        name="rail"
        :editor="editor"
      />
    </DrawingTools>
    <main
      ref="stage"
      class="free-canvas"
      :class="{ pan, draw: drawing && !pan, dragging: drag || frameDrop }"
      @contextmenu="showContext($event)"
      @pointerdown="pointerDown"
      @pointermove="point"
      @pointerup="point"
      @pointerleave="point()"
      @dblclick="doubleClick"
      @wheel.prevent="wheel"
      @drop.prevent="drop"
      @dragover.prevent="images.over"
      @dragleave="images.leave"
    >
      <Canvas :editor="editor" />
    </main>
    <Inspector :editor="editor" />
    <Review :editor="editor" />
    <ImagePicker :images="images" />
    <ImportPages
      v-if="pageImport.isOpen.value"
      :room="pageImport.room.value"
      @add="canvas.addPages"
      @close="pageImport.isOpen.value = false"
    />
    <Transition
      leave-active-class="pointer-events-none transition-opacity duration-300"
      leave-to-class="opacity-0"
    >
      <Splash v-if="opening" />
    </Transition>
  </Hints>
</template>
