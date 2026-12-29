<script setup lang="ts">
import {
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    Circle,
    CornerDownLeft,
    Diamond,
    Eye,
    EyeOff,
    Group,
    Image,
    Layers,
    LoaderCircle,
    LockKeyhole,
    LockKeyholeOpen,
    type LucideIcon,
    Package,
    PanelTop,
    Repeat2,
    Rows3,
    Scan,
    Spline,
    Square,
    SquareDashed,
    TextCursorInput,
    Type,
} from '@lucide/vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import { canMoveRows, type Destination, type RowEdit } from '../../core/layerActions';
import { layerRows, type Page } from '../../core/model';
import { moveSteps } from '../canvas/templateDrag';
import { type ComponentFocus, editable } from '../componentFocus';
import { InputControl, ToolButton, TreeRow, useInspectorDrag } from '../controls';
import {
    type ChildView,
    childViews,
    inputsOf,
    layerName,
    previewFor,
    slotInitial,
} from '../preview/session';

import type { TextHit } from '../../core/directText';
import type { SelectionTarget } from '../../core/layerSelection';
import type { Step } from '../../frameworks/shared/structure';

const props = defineProps<{
    focus?: ComponentFocus;
    page: Page;
    selection: string[];
    activeSlot: string;
    dropSlot?: Destination;
    selected: string;
    childId: string;
    pointed?: SelectionTarget;
    // The selected component opens.
    opening?: boolean;
}>();
const emit = defineEmits<{
    pick: [id: string, child: string];
    pickSlot: [id: string, name: string];
    toggleLayer: [id: string];
    updateRow: [id: string, key: RowEdit, name?: string];
    moveTemplate: [row: SelectionTarget, steps: Step[]];
    moveLayers: [ids: string[], dest: Destination];
    context: [event: MouseEvent, target: SelectionTarget];
    edit: [];
    editText: [target: SelectionTarget, key: string];
    hover: [target?: SelectionTarget];
}>();
const icons = {
    frame: Scan,
    rect: Square,
    circle: Circle,
    image: Image,
    text: Type,
    vue: Layers,
    card: Layers,
};

function visibleTexts(child: ChildView): TextHit[] {
    return child.texts.filter((hit) => hit.key.startsWith('$') && ! hit.hidden);
}

// A text in a prop is part of its component, not a layer inside it.
function isPropText({ key }: TextHit): boolean {
    return key.startsWith('$attr-');
}

function siteIcon(child: ChildView, opensDefinition: boolean): LucideIcon {
    if (opensDefinition) {
        return Diamond;
    }

    if (child.repeated) {
        return Repeat2;
    }

    if (! child.element) {
        return Package;
    }

    const tag = child.element.tag ?? child.name;

    if (tag === 'svg') {
        return Spline;
    }

    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        return TextCursorInput;
    }

    if (tag === 'img') {
        return Image;
    }

    if (visibleTexts(child).length || /^h[1-6]$/.test(tag)) {
        return Type;
    }

    return tag === 'main' ? PanelTop : Rows3;
}

type Row = SelectionTarget & {
    key: string;
    parent?: string;
    name: string;
    hint?: string;
    icon: LucideIcon;
    opensDefinition?: boolean;
    title: string;
    depth: number;
    branch: boolean;
    frame?: boolean;
    outlet?: string;
    // The key of a text inside the layer.
    text?: string;
    // The text of a layer that has only one, so it has no row of its own.
    ownText?: string;
    // The position in the code. Texts and layers with one parent share this order.
    start?: number;
    dim?: boolean;
    fixed?: boolean;
    hidden?: boolean;
    locked?: boolean;
    inherited?: boolean;
    blocked?: boolean;
};

const tree = ref<HTMLElement>();
const folded = ref(new Set<string>());
// Linked viewports have one disclosure state. Template ids are local to a preview.
const rows = computed(() => {
    const list: Row[] = [];
    const lookup = new Map<string, Row>();

    function append(row: Omit<Row, 'depth' | 'branch'>): void {
        const parent = row.parent && lookup.get(row.parent);

        if (parent) {
            parent.branch = true;
        }

        const entry = {
            ...row,
            inherited: !! parent && parent.blocked,
            blocked: !! (row.hidden || row.locked || (parent && parent.blocked)),
            depth: parent ? parent.depth + 1 : 0,
            branch: false,
        };
        lookup.set(row.key, entry);
        list.push(entry);
    }

    for (const currentLayer of layerRows(props.page, props.selected)) {
        const key = currentLayer.linked || currentLayer.id;
        const name =
            currentLayer.kind === 'text' && currentLayer.name === 'Text'
                ? currentLayer.text
                : currentLayer.name;
        append({
            key,
            parent:
                currentLayer.slotName &&
                lookup.has(currentLayer.parent + '/slot/' + currentLayer.slotName)
                    ? currentLayer.parent + '/slot/' + currentLayer.slotName
                    : (currentLayer.parent ?? undefined),
            layer: currentLayer.id,
            child: '',
            name,
            title: currentLayer.source?.path ?? name,
            hint: currentLayer.linked ? 'All sizes' : '',
            icon: currentLayer.group ? Group : icons[currentLayer.kind],
            frame: currentLayer.kind === 'frame',
            fixed: !! props.focus && ! currentLayer.parent,
            hidden: currentLayer.hidden,
            locked: currentLayer.locked,
        });
        const inputs =
            currentLayer.source &&
            ! currentLayer.linked &&
            ! currentLayer.id.startsWith('definition-')
                ? inputsOf(currentLayer.source)
                : undefined;
        const slots = inputs?.slots;

        for (const outlet of Object.keys(slots ?? {})) {
            const filled = props.page.nodes.some(
                (child) => child.parent === currentLayer.id && child.slotName === outlet,
            );
            const label =
                currentLayer.source?.slots?.[outlet] ?? slotInitial(inputs, outlet, filled);
            append({
                key: key + '/slot/' + outlet,
                parent: key,
                layer: currentLayer.id,
                child: '',
                outlet,
                name: (outlet === 'default' ? 'Default' : outlet) + ' slot',
                icon: SquareDashed,
                title: 'Drop layers here or select to paste',
                hint: label || (filled ? '' : 'Empty'),
            });
        }

        const children = childViews.get(currentLayer.id) ?? [];
        const parents = new Set(children.map((child) => child.parentId));

        for (const currentChild of children) {
            const opensDefinition = editable(
                currentLayer.source,
                currentChild.componentPath,
                props.focus,
            );
            const title = currentChild.name + ' · line ' + currentChild.line;
            const texts = visibleTexts(currentChild);
            const contents = texts.filter((text) => ! isPropText(text));
            // One text without other layers is the layer itself.
            const ownRows = contents.length > 1 || parents.has(currentChild.id);
            append({
                key: key + '/' + currentChild.id,
                parent: currentChild.parentId ? key + '/' + currentChild.parentId : key,
                layer: currentLayer.id,
                child: currentChild.id,
                start: currentChild.start,
                dim: !! slots,
                opensDefinition,
                ownText: ownRows ? undefined : texts[0]?.key,
                icon: siteIcon(currentChild, opensDefinition),
                name: layerName(currentChild),
                title: opensDefinition ? title + ' · Double-click to edit component' : title,
                hint:
                    texts.find(isPropText)?.value ??
                    (currentChild.element?.label || ownRows ? undefined : texts[0]?.value) ??
                    currentChild.element?.label ??
                    currentChild.slotLabel ??
                    String(
                        currentChild.fields.find((field) => field.kind === 'string')?.initial ?? '',
                    ),
            });

            if (! ownRows) {
                continue;
            }

            for (const { key: text, value, start } of contents) {
                append({
                    key: key + '/' + currentChild.id + '/text/' + text,
                    parent: key + '/' + currentChild.id,
                    layer: currentLayer.id,
                    child: currentChild.id,
                    text,
                    start,
                    dim: !! slots,
                    icon: Type,
                    name: value,
                    title: 'Double-click to edit text',
                });
            }
        }
    }

    // Projected children are stored on their instance, but appear under their outlet.
    const groups = new Map<string | undefined, Row[]>();

    for (const row of list) {
        const parent = row.parent && lookup.has(row.parent) ? row.parent : undefined;

        if (! groups.has(parent)) {
            groups.set(parent, []);
        }

        groups.get(parent)!.push(row);
    }

    // Match the reading order around the label, even when the last drop was on its left.
    const first = new Set(
        props.page.nodes.filter((layer) => layer.beforeText).map((layer) => layer.id),
    );

    for (const [key, items] of groups) {
        if (items.some((row) => row.text)) {
            items.sort((one, other) => (one.start ?? 0) - (other.start ?? 0));
        }

        if (! key || ! lookup.get(key)?.outlet) {
            continue;
        }

        items.sort(
            (currentFirst, second) =>
                Number(first.has(second.layer)) - Number(first.has(currentFirst.layer)),
        );
    }

    function flatten(parent?: string): Row[] {
        return (groups.get(parent) ?? []).flatMap((row) => [row, ...flatten(row.key)]);
    }

    return { list: flatten(), lookup };
});
const branches = computed(() => rows.value.list.filter((row) => row.branch));
const visible = computed(() => {
    const hidden = new Set<string>();

    return rows.value.list.filter((row) => {
        if (row.parent && (hidden.has(row.parent) || folded.value.has(row.parent))) {
            hidden.add(row.key);

            return false;
        }

        return true;
    });
});

function toggle(key: string): void {
    if (folded.value.has(key)) {
        folded.value.delete(key);
    } else {
        folded.value.add(key);
    }
}

function toggleAll(): void {
    folded.value = folded.value.size ? new Set() : new Set(branches.value.map((row) => row.key));
}

const active = computed(
    () =>
        rows.value.list.find(
            (row) =>
                row.layer === props.selected &&
                row.child === props.childId &&
                ! row.text &&
                (row.outlet ?? '') === props.activeSlot,
        )?.key,
);
watch(
    active,
    async (key) => {
        if (! key) {
            return;
        }

        reveal(rows.value.lookup.get(key));
        await nextTick();
        tree.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    },
    { immediate: true },
);
onUnmounted(() => emit('hover'));
const rename = ref<{ key: string; value: string }>();

async function startRename(row: Row): Promise<void> {
    if (row.outlet || row.child || row.blocked || row.fixed) {
        return;
    }

    rename.value = { key: row.key, value: row.name };
    await nextTick();
    tree.value?.querySelector<HTMLInputElement>('.tree-name')?.select();
}

function doubleClick(row: Row): void {
    const text = row.text ?? row.ownText;

    if (row.opensDefinition) {
        emit('edit');
    } else if (text) {
        emit('editText', row, text);
    } else if (! row.child) {
        void startRename(row);
    }
}

function finishRename(row: Row): void {
    const value = rename.value;
    rename.value = undefined;

    if (value?.key === row.key && value.value !== row.name) {
        emit('updateRow', row.layer, 'name', value.value);
    }
}

function onKey(event: KeyboardEvent): void {
    if (
        event.key !== 'F2' ||
        ! active.value ||
        ! tree.value?.offsetWidth ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLOptionElement ||
        document.querySelector('dialog[open]')
    ) {
        return;
    }

    const row = rows.value.lookup.get(active.value);

    if (! row || row.child || row.fixed || dragging.value.length) {
        return;
    }

    event.preventDefault();
    reveal(row);
    void startRename(row);
}

onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

function reveal(row?: Row): void {
    while (row?.parent) {
        folded.value.delete(row.parent);
        row = rows.value.lookup.get(row.parent);
    }
}

const drag = useInspectorDrag();

interface Cue {
    steps?: Step[];
    dest: Destination;
    key?: string;
    edge: 'before' | 'after' | 'inside' | 'canvas';
    depth: number;
}

const cue = ref<Cue>();
const dragging = ref<string[]>([]);
let suppressClick = false;

function toggleFlag(row: Row, key: 'hidden' | 'locked'): void {
    emit('hover');
    emit('updateRow', row.layer, key);
}

function openMenu(event: MouseEvent, row: Row): void {
    if (row.blocked) {
        return;
    }

    if (row.outlet) {
        emit('pickSlot', row.layer, row.outlet);
    } else if (props.activeSlot && props.selected === row.layer) {
        emit('pick', row.layer, row.child);
    }

    emit('context', event, { layer: row.layer, child: row.child });
}

function choose(event: MouseEvent, row: Row): void {
    if (suppressClick && event.detail) {
        return;
    }

    if (row.outlet) {
        return emit('pickSlot', row.layer, row.outlet);
    }

    if (event.shiftKey && ! row.child) {
        emit('toggleLayer', row.layer);
    } else {
        emit('pick', row.layer, row.child);
    }
}

function templateDestination(event: PointerEvent, source: Row): Cue | undefined {
    const line = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('.tree-line');

    if (! line || ! tree.value?.contains(line)) {
        return;
    }

    const target = rows.value.lookup.get(line.dataset.key!);

    if (! target?.child || target.text || target.layer !== source.layer || target.blocked) {
        return;
    }

    const instance = props.page.nodes.find(
        (currentLayer) => currentLayer.id === source.layer,
    )?.source;
    const entry = instance?.vite && previewFor(instance)?.entry;

    if (! entry) {
        return;
    }

    const bounds = line.getBoundingClientRect();
    const ratio = (event.clientY - bounds.y) / bounds.height;
    const container =
        entry.elements.find((site) => site.id === target.child)?.tree?.close !== undefined;
    let edge: 'inside' | 'before' | 'after';

    if (container && ratio > 0.24 && ratio < 0.76) {
        edge = 'inside';
    } else if (ratio < 0.5) {
        edge = 'before';
    } else {
        edge = 'after';
    }

    const steps = moveSteps(entry, source.child, target.child, edge);

    if (! steps) {
        return;
    }

    const list = visible.value;
    let index = list.indexOf(target);

    if (edge === 'after') {
        while (list[index + 1]?.depth > target.depth) {
            index++;
        }
    }

    return { steps, edge, key: list[index].key, depth: target.depth, dest: { parent: null } };
}

function destination(event: PointerEvent): Cue | undefined {
    const target = document.elementFromPoint(event.clientX, event.clientY);

    if (! target || ! tree.value?.contains(target)) {
        return;
    }

    const line = target.closest<HTMLElement>('.tree-line');

    if (! line) {
        return props.focus ? undefined : { edge: 'canvas', dest: { parent: null }, depth: 0 };
    }

    const row = rows.value.lookup.get(line.dataset.key!);

    if (! row || row.child || dragging.value.includes(row.layer)) {
        return;
    }

    if (row.outlet) {
        return {
            key: row.key,
            depth: row.depth,
            edge: 'inside',
            dest: { parent: row.layer, slotName: row.outlet },
        };
    }

    const bounds = line.getBoundingClientRect();
    const offset = (event.clientY - bounds.y) / bounds.height;

    if (row.frame && (row.fixed || (offset > 0.24 && offset < 0.76))) {
        return { key: row.key, depth: row.depth, edge: 'inside', dest: { parent: row.layer } };
    }

    if (row.fixed) {
        return;
    }

    const parentRow = row.parent && rows.value.lookup.get(row.parent);
    const slotName = parentRow ? parentRow.outlet : undefined;
    const parent = parentRow && parentRow.outlet ? parentRow.layer : (row.parent ?? null);
    const beforeText = slotName
        ? props.page.nodes.find((currentLayer) => currentLayer.id === row.layer)?.beforeText
        : undefined;

    if (offset < 0.5) {
        return {
            key: row.key,
            depth: row.depth,
            edge: 'before',
            dest: { parent, slotName, beforeText, before: row.layer },
        };
    }

    // Place the line below the entire expanded branch, including preview rows.
    const list = visible.value;
    let index = list.indexOf(row) + 1;

    while (index < list.length && list[index].depth > row.depth) {
        index++;
    }

    const next = list
        .slice(index)
        .find((item) => item.parent === row.parent && ! dragging.value.includes(item.layer));

    return {
        key: list[index - 1].key,
        depth: row.depth,
        edge: 'after',
        dest: { parent, slotName, beforeText, before: next?.layer },
    };
}

function beginDrag(event: PointerEvent, row: Row): void {
    suppressClick = false;

    if (event.button !== 0 || row.outlet || row.text || row.fixed || row.blocked) {
        return;
    }

    if (
        row.child &&
        ! props.page.nodes.find((currentLayer) => currentLayer.id === row.layer)?.source?.vite
    ) {
        return;
    }

    const ids = props.selection.includes(row.layer) ? props.selection : [row.layer];
    let scroll = 0;

    function move(ev: PointerEvent): void {
        cancelAnimationFrame(scroll);

        if (! dragging.value.length) {
            if (Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) < 5) {
                return;
            }

            dragging.value = row.child ? [row.key] : ids;
            suppressClick = true;
            emit('hover');
        }

        if (row.child) {
            cue.value = templateDestination(ev, row);
        } else {
            const target = destination(ev);
            cue.value = target && canMoveRows(props.page, ids, target.dest) ? target : undefined;
        }

        const pane = tree.value!;
        const box = pane.getBoundingClientRect();

        if (
            ev.clientX < box.left ||
            ev.clientX > box.right ||
            ev.clientY < box.top ||
            ev.clientY > box.bottom
        ) {
            return;
        }

        let speed;

        if (ev.clientY < box.top + 22) {
            speed = -5;
        } else if (ev.clientY > box.bottom - 22) {
            speed = 5;
        } else {
            speed = 0;
        }

        if (speed) {
            scroll = requestAnimationFrame(() => {
                const before = pane.scrollTop;
                pane.scrollTop += speed;

                if (before !== pane.scrollTop) {
                    move(ev);
                }
            });
        }
    }

    drag(event, move, (abort) => {
        cancelAnimationFrame(scroll);
        const steps = cue.value?.steps;
        const destination = cue.value?.dest;
        cue.value = undefined;
        dragging.value = [];

        if (! abort && steps) {
            emit('moveTemplate', { layer: row.layer, child: row.child }, steps);
        } else if (! abort && destination) {
            if (destination.parent) {
                folded.value.delete(destination.parent);
            }

            emit('moveLayers', ids, destination);
            void nextTick(() =>
                tree.value
                    ?.querySelector('[aria-current=true]')
                    ?.scrollIntoView({ block: 'nearest' }),
            );
        }
    });
}

defineExpose({
    renameActive: () => {
        const row = active.value && rows.value.lookup.get(active.value);

        if (row) {
            reveal(row);
            void startRename(row);
        }
    },
});
</script>
<template>
  <section class="layer-tree">
    <div class="row">
      <h4 class="grow">
        {{ $t('layers') }}
      </h4>
      <ToolButton
        v-if="branches.length"
        variant="icon"
        :tooltip="folded.size ? $t('expandAllLayers') : $t('collapseAllLayers')"
        @click="toggleAll"
      >
        <ChevronsUpDown v-if="folded.size" /><ChevronsDownUp v-if="! (folded.size)" />
      </ToolButton>
    </div>
    <div
      ref="tree"
      class="tree-scroll"
      :class="{ rearranging: dragging.length }"
      @mouseleave="emit('hover')"
    >
      <p
        v-if="!visible.length"
        class="muted px-2"
      >
        {{ $t('noLayers') }}
      </p>
      <TreeRow
        v-for="r in visible"
        :key="r.key"
        :depth="r.depth"
        :disabled="r.blocked"
        :data-outlet="r.outlet"
        :data-owner="r.outlet ? r.layer : undefined"
        :data-key="r.key"
        :class="{
          'slot-target':
            r.outlet && dropSlot?.parent === r.layer && dropSlot.slotName === r.outlet,
          muted: r.dim,
          outlet: !!r.outlet,
          moving: dragging.includes(r.layer) || dragging.includes(r.key),
          ['drop-' + cue?.edge]: cue?.key === r.key,
        }"
        :style="{
          '--indent': Math.min(cue?.depth ?? 0, 10) * 12 + 8 + 'px',
        }"
        @contextmenu="openMenu($event, r)"
        @mouseenter="
          !r.blocked && !dragging.length && emit('hover', { layer: r.layer, child: r.child })
        "
        @mouseleave="emit('hover')"
      >
        <ToolButton
          v-if="r.branch"
          class="disclosure"
          :aria-expanded="!folded.has(r.key)"
          :aria-label="folded.has(r.key) ? $t('expandNamedLayer', { name: r.name }) : $t('collapseNamedLayer', { name: r.name })"
          @click="toggle(r.key)"
        >
          <ChevronRight />
        </ToolButton>
        <span
          v-if="! (r.branch)"
          class="disclosure"
        />
        <InputControl
          v-if="rename?.key === r.key"
          v-model="rename.value"
          variant="bare"
          class="tree-name"
          :aria-label="$t('renameLayer')"
          @blur="finishRename(r)"
          @keydown.enter.prevent="finishRename(r)"
          @keydown.esc.stop.prevent="rename = undefined"
        />
        <ToolButton
          v-if="! (rename?.key === r.key)"
          variant="item"
          :disabled="r.blocked"
          :class="{
            chosen:
              !childId &&
              !r.child &&
              (r.outlet ? active === r.key : !activeSlot && selection.includes(r.layer)),
            selected: active === r.key && !!r.child,
            pointed: !r.outlet && !r.text && r.layer === pointed?.layer && r.child === pointed.child,
          }"
          :aria-current="active === r.key ? 'true' : undefined"
          :tooltip="r.title"
          @pointerdown="beginDrag($event, r)"
          @click="choose($event, r)"
          @dblclick="doubleClick(r)"
        >
          <component
            :is="opening && active === r.key ? LoaderCircle : r.icon"
            :class="{ pink: r.opensDefinition, 'animate-spin': opening && active === r.key }"
          />
          <span class="truncate">{{ r.name }}</span>
          <span
            v-if="r.hint"
            class="muted truncate"
          >{{ r.hint }}</span>
        </ToolButton>
        <template
          v-if="!r.outlet && !r.child && !r.fixed && !r.inherited && rename?.key !== r.key"
        >
          <ToolButton
            variant="icon"
            class="row-control"
            :class="{ persistent: r.locked }"
            :aria-label="r.locked ? $t('unlockNamedLayer', { name: r.name }) : $t('lockNamedLayer', { name: r.name })"
            :tooltip="r.locked ? $t('unlockLayer') : $t('lockLayer')"
            @click="toggleFlag(r, 'locked')"
          >
            <LockKeyhole v-if="r.locked" /><LockKeyholeOpen v-if="! (r.locked)" />
          </ToolButton>
          <ToolButton
            variant="icon"
            class="row-control"
            :class="{ persistent: r.hidden }"
            :aria-label="r.hidden ? $t('showNamedLayer', { name: r.name }) : $t('hideNamedLayer', { name: r.name })"
            :tooltip="r.hidden ? $t('showOnCanvas') : $t('hideOnCanvas')"
            @click="toggleFlag(r, 'hidden')"
          >
            <EyeOff v-if="r.hidden" /><Eye v-if="! (r.hidden)" />
          </ToolButton>
        </template>
      </TreeRow>
      <div
        v-if="dragging.length && !focus && !rows.lookup.get(dragging[0])?.child"
        class="drop-root"
        :class="{ 'drop-inside': cue?.edge === 'canvas' }"
      >
        <CornerDownLeft />{{ $t('moveToCanvas') }}
      </div>
    </div>
  </section>
</template>

<style scoped>
.outlet .item svg {
    color: var(--component-ui);
}
.slot-target {
    outline: 1px solid var(--signal);
    border-radius: 5px;
}
.tree-line.muted .item:not(.selected):not(:hover) {
    opacity: 0.62;
}
</style>
