<script setup lang="ts">
import { Component as ComponentIcon, Diamond, GripVertical, Scan } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { sizeDescription } from '../../core/canvasSizing';
import { children, node, viewports } from '../../core/model';
import { editable, mounted, openedPath } from '../componentFocus';
import { ToolButton } from '../controls';
import HostSlot from '../HostSlot.vue';
import { childViews, horizontalOverflow, layerName, pendingViews } from '../preview/session';
import { icons, viewportIcon } from '../toolbar/tools';
import AgentLayers from './_AgentLayers.vue';
import Controls from './_Controls.vue';
import Guides from './_Guides.vue';
import Handles from './_Handles.vue';
import Resize from './_Resize.vue';
import Spacing from './_Spacing.vue';
import AgentBadge from './AgentBadge.vue';
import CanvasLayer from './CanvasLayer.vue';
import CanvasTools from './CanvasTools.vue';
import FramePresets from './FramePresets.vue';
import ViewportBar from './ViewportBar.vue';

import type { EditorSession } from '../useEditor';

const { editor } = defineProps<{ editor: EditorSession }>();
const { t } = useI18n();
const { canvas, templateEditing, viewport, text, renderPage, treeHover, frameDrop, openTab } =
    editor;
const {
    focus,
    context,
    exitFocus,
    returnTo,
    h: history,
    transparentBackdrop,
    page,
    selected,
    multiple,
    groupBox,
    groupBoxes,
    guides,
    spacing,
    adjust,
    adjusting,
    measure,
    insertion: flowInsertion,
    slotDrop,
    showHandles,
    gaps,
    marquee,
    layer,
    layers,
    drawing,
    hover,
    canvasHover,
    hoverHint,
    editing,
    pan,
    box,
    tx,
    ty,
    scale,
    message,
    pick,
    patch,
    previewStyle,
    undo,
    fit,
    zoom,
    addCentered,
    createFrame,
    previewOrder,
    finishText,
} = canvas;
const { options: destinations, drag, busy } = templateEditing;
const { child, echoes, activeScope, fluidFrame, responsive } = viewport;
const { activeText, inspectorLayer } = text;

const canvasTarget = computed(() => {
    const { target, replaced, frame } = drag.value ?? {};

    return target ? undefined : (replaced ?? frame);
});

const marker = computed(
    () => canvasTarget.value?.marker ?? (frameDrop.value ?? drag.value)?.target?.marker,
);

const markerDirection = computed(() => {
    if (marker.value?.w === 0) {
        return 'vertical';
    }

    return marker.value?.h === 0 ? 'horizontal' : 'inside';
});

const dropDescription = computed(() => {
    const { target, replaced, open } = drag.value ?? {};

    if (replaced || target?.replace) {
        return t('replaceImage', { name: replaced?.name ?? target?.name });
    }

    if (target) {
        const place = target.placement + ' ' + target.name;

        return target.repeated ? t('inEachRow', { place }) : place;
    }

    if (canvasTarget.value) {
        return 'Inside ' + canvasTarget.value.name;
    }

    return open ? t('onTheCanvas') : t('noDropHere');
});

const markerOrigin = computed(() =>
    canvasTarget.value
        ? { x: 0, y: 0 }
        : (frameDrop.value?.origin ?? drag.value?.origin ?? box.value),
);

const namedFrames = computed(() =>
    layers.value.filter(
        (candidate) =>
            ! candidate.hidden &&
            ! candidate.group &&
            ! candidate.parent &&
            (candidate.kind === 'frame' || candidate.linked || (candidate.source && ! focus.value)),
    ),
);

const activeParent = computed(() =>
    context.value && focus.value ? node(context.value, focus.value.owner) : undefined,
);

const trail = computed(() =>
    canvas.currentPath.value.map((item) => {
        const view =
            item.child &&
            childViews.get(item.layer)?.find((candidate) => candidate.id === item.child);
        const current = node(page.value, item.layer);

        return {
            ...item,
            name: view ? layerName(view) : (current?.name ?? ''),
            component: !! view && editable(current?.source, view.componentPath, focus.value),
        };
    }),
);
</script>
<template>
  <HostSlot
    name="canvas"
    :editor="editor"
  />
  <div
    v-if="!layers.length && !drawing"
    class="blank-tools"
  >
    <ToolButton @click="addCentered('frame')">
      <Scan />{{ $t('startWithAFrame') }} <kbd>{{ $t('f') }}</kbd>
    </ToolButton>
    <ToolButton @click="openTab('Components')">
      <ComponentIcon />{{ $t('insertComponent') }}
    </ToolButton>
  </div>
  <div
    class="world"
    :style="{
      transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')',
      '--z': scale,
      '--preview-backdrop': transparentBackdrop ? 'transparent' : undefined,
    }"
  >
    <div
      v-if="activeParent && context && !mounted(focus)"
      class="focus-backdrop"
      inert
    >
      <CanvasLayer
        :layer="activeParent"
        :page="context"
        hover=""
      />
    </div>
    <div
      v-for="item in namedFrames"
      v-show="!frameDrop || item.id !== selected"
      :key="item.id"
      class="board-name row"
      :inert="!!item.locked"
      :style="{
        left: item.x + 'px',
        bottom: 'auto',
        top: 'calc(' + item.y + 'px - 26px / var(--z))',
      }"
      :data-layer="item.id"
    >
      <template v-if="item.linked">
        <component :is="viewportIcon(item.w)" />
        <span v-if="item.w * scale > 146">{{ viewports.find((value) => value.w === item.w)?.label ?? item.name }} {{ $t('dot') }} </span>{{ item.w }} {{ $t('px') }}
        <span
          v-if="horizontalOverflow.has(item.id)"
          class="clip-warning"
        >{{ $t('overflow') }}</span>
      </template>
      <template v-if="!item.linked">
        <component :is="icons[item.kind]" />{{ item.name }}
      </template>
      <span
        v-if="pendingViews.has(item.id)"
        class="building-preview"
        role="status"
      >{{ $t('buildingPreview') }}</span>
    </div>
    <CanvasLayer
      v-for="item in children(renderPage, null).filter((item) => !item.hidden)"
      :key="item.id"
      :layer="item"
      :preview-order="previewOrder"
      :text-edit="editing ? { id: editing, finish: finishText } : undefined"
      :class="{ 'frame-ghost': frameDrop && selected === item.id }"
      :page="renderPage"
      :hover="
        hover ||
          (treeHover && !treeHover.child ? treeHover.layer : '') ||
          (!canvasHover?.child && canvasHover?.layer !== selected
            ? canvasHover?.layer
            : '') ||
          ''
      "
      :hover-site="treeHover ?? canvasHover"
    />
    <div
      v-for="echo in echoes"
      :key="echo.id"
      class="selection linked-outline"
      :style="{
        left: echo.x + 'px',
        top: echo.y + 'px',
        width: echo.w + 'px',
        height: echo.h + 'px',
      }"
    />
    <div
      v-if="box && child && (child.w || child.h) && !activeText"
      class="selection"
      :style="{
        left: box.x + child.x + 'px',
        top: box.y + child.y + 'px',
        width: child.w + 'px',
        height: child.h + 'px',
      }"
    >
      <span
        v-if="destinations?.parent && !pan && !drawing"
        class="template-grip"
        :data-layer="box.id"
        :data-child="child.id"
        :title="$t('dragToReorder', { name: layerName(child) })"
      ><GripVertical />{{ busy ? 'Building…' : layerName(child) }}</span>
      <span v-if="!destinations?.parent || pan || drawing">{{ layerName(child) }}</span>
      <Spacing
        v-if="
          child.element &&
            inspectorLayer?.source &&
            showHandles &&
            !busy &&
            !drag &&
            child.w * scale > 44 &&
            child.h * scale > 24
        "
        :key="box.id + child.id"
        :scope="activeScope"
        :view="child"
        :views="childViews.get(box.id) ?? []"
        :source="inspectorLayer.source"
        :zoom="scale"
        @preview="previewStyle($event ? { source: $event } : undefined)"
        @edit="patch({ source: $event })"
      />
    </div>
    <div
      v-if="box && !child && !multiple && !editing && !activeText && !frameDrop"
      class="selection"
      :class="{ blue: box.kind !== 'card' && !box.source }"
      :style="{
        left: box.x + 'px',
        top: box.y + 'px',
        width: box.w + 'px',
        height: box.h + 'px',
      }"
    >
      <Resize
        :box="box"
        :supports-hug="canvas.supportsHug"
      />
      <Handles
        v-if="!box.source && !['circle', 'text'].includes(box.kind) && showHandles"
        :key="box.id"
        :box="box"
        :page="page"
        :zoom="scale"
        :active="adjusting"
        :measure="measure"
        @adjust="adjust"
      />
      <span
        v-if="!gaps.length && !spacing.length && !adjusting && !flowInsertion"
        class="size-chip"
        @pointerdown.stop
        @dblclick.stop
      >
        <template
          v-for="axis in ['w', 'h'] as const"
          :key="axis"
        >
          <template v-if="axis === 'h'"> × </template>
          <ToolButton
            v-if="!canvas.resizing.value && canvas.sizeModes(axis).length > 1"
            :aria-label="axis === 'w' ? $t('cycleWidthSizing') : $t('cycleHeightSizing')"
            :tooltip="
              (axis === 'w' ? 'Width' : 'Height') +
                ' · ' +
                canvas.sizeModes(axis).join(' → ')
            "
            :data-mode="(axis === 'w' ? box.widthMode : box.heightMode) ?? 'fixed'"
            @click.stop="canvas.cycleSize(axis)"
          >
            {{ Math.round(box[axis] * 10) / 10 }}
          </ToolButton>
          <template v-if="canvas.resizing.value || canvas.sizeModes(axis).length <= 1">{{ Math.round(box[axis] * 10) / 10 }}</template>
        </template>
        <template v-if="canvas.resizing.value"> {{ $t('dot') }} {{ sizeDescription(box) }}</template>
      </span>
    </div>
    <div
      v-if="hoverHint && !activeText && !treeHover"
      class="hover-hint"
      :style="{ left: hoverHint.x + 'px', top: hoverHint.y + 'px' }"
    >
      {{ hoverHint.label }}
    </div>
    <AgentLayers
      :canvas="canvas.activeCanvas.value?.id"
      :parent-of="(id) => node(page, id)?.parent"
      :measure="measure"
    />
    <Guides
      :guides="guides"
      :gaps="spacing.length ? spacing : gaps"
      :insertion="flowInsertion"
      :marquee="marquee"
      :group="groupBox"
      :items="groupBoxes"
    />
    <div
      v-if="slotDrop"
      class="template-marker inside"
      data-direction="inside"
      :style="{
        left: slotDrop.box.x + 'px',
        top: slotDrop.box.y + 'px',
        width: slotDrop.box.w + 'px',
        height: slotDrop.box.h + 'px',
      }"
    />
    <div
      v-if="slotDrop"
      class="template-hint slot-hint"
      :style="{ left: slotDrop.point.x + 'px', top: slotDrop.point.y + 'px' }"
    >
      {{ slotDrop.name }} {{ $t('dot') }} {{ slotDrop.dest.beforeText ? 'Insert first' : 'Add last' }}
    </div>
    <div
      v-if="markerOrigin && marker"
      class="template-marker"
      :data-direction="markerDirection"
      :class="{
        inside: canvasTarget
          ? marker.w > 0 && marker.h > 0
          : (frameDrop ?? drag)?.target?.placement === 'inside',
      }"
      :style="{
        left: markerOrigin.x + marker.x + 'px',
        top: markerOrigin.y + marker.y + 'px',
        width: marker.w + 'px',
        height: marker.h + 'px',
      }"
    />
    <div
      v-if="drag"
      class="template-hint"
      :class="{ invalid: !drag.target && !canvasTarget && !drag.open }"
      :style="{ left: drag.point.x + 'px', top: drag.point.y + 'px' }"
    >
      {{ drag.copy ? 'Copy · ' : '' }}{{ drag.component ? drag.component + ' · ' : ''
      }}{{ dropDescription }}
    </div>
  </div>
  <div
    v-if="frameDrop"
    class="template-hint frame-hint"
    :class="{ invalid: !frameDrop.target }"
    :style="{
      '--pointer-x': tx + frameDrop.point.x * scale + 'px',
      '--pointer-y': ty + frameDrop.point.y * scale + 'px',
    }"
  >
    <template v-if="frameDrop.target">
      {{ $t('place') }} {{ frameDrop.frame }} {{ frameDrop.target.placement }}
      {{ frameDrop.target.name }}
    </template>
    <template v-if="!frameDrop.target">
      {{ $t('moveOverASupportedPageLayer') }}
    </template>
  </div>
  <nav
    v-if="focus"
    class="component-path"
    :aria-label="$t('componentPath')"
  >
    <template
      v-for="(name, depth) in [activeParent?.name, ...openedPath(focus).slice(0, -1).map((opened) => opened.name)]"
      :key="depth"
    >
      <ToolButton @click="returnTo(depth)">
        {{ name }}
      </ToolButton><span> / </span>
    </template>
    <b :title="$t('sharedChangesUpdateThisComponentAcrossTheCanvas')"><Diamond />{{ focus.name }} <small>{{ $t('shared') }}</small></b>
    <span
      v-if="pendingViews.size"
      class="building-preview"
      role="status"
    >{{ $t('buildingPreview') }}</span>
    <ToolButton
      :tooltip="focus.parent ? $t('done') : $t('returnToPageEscape')"
      @click="exitFocus"
    >
      {{ $t('done') }}
    </ToolButton>
  </nav>
  <FramePresets
    v-if="drawing === 'frame' && !pan"
    @create="createFrame"
  />
  <ViewportBar
    v-if="
      !multiple &&
        !focus &&
        layer &&
        ((layer.source && !layer.parent) || fluidFrame) &&
        !drawing
    "
    :width="fluidFrame?.w ?? layer.w"
    :all="!!layer.linked"
    :single="!!fluidFrame"
    :busy="busy || !!drag"
    @select="responsive"
  />
  <CanvasTools
    v-if="
      box &&
        !multiple &&
        !editing &&
        !activeText &&
        !drag &&
        !frameDrop &&
        !busy &&
        !drawing &&
        !pan &&
        showHandles
    "
    :path="trail"
    @pick="pick"
  />
  <AgentBadge
    :canvases="canvas.canvases.value.items"
    :current="canvas.activeCanvas.value?.id"
    @canvas="canvas.manageCanvas({ type: 'open', id: $event })"
  />
  <Controls
    :can-undo="!!history.past.length"
    :can-redo="!!history.future.length"
    :scale="scale"
    @undo="undo"
    @zoom="zoom"
    @fit="fit"
  />
  <div
    v-if="message"
    class="toast"
  >
    {{ message }}
  </div>
</template>
<style src="./canvas.css"></style>
