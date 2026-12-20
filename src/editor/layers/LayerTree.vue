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
    LockKeyhole,
    LockKeyholeOpen,
    PanelTop,
    Rows3,
    Scan,
    Square,
    SquareDashed,
    Type,
} from '@lucide/vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import { canMoveRows, type Destination, type RowEdit } from '../../core/layerActions';
import { layerRows, type Page } from '../../core/model';
import { InputControl, ToolButton, TreeRow } from '../../ui';
import { useInspectorDrag } from '../../ui/composables/useInspectorDrag';
import { moveSteps } from '../interactions/templateDrag';
import { type ChildView, childViews, previewFor, slotInitial } from '../preview/session';

import type { SelectionTarget } from '../../core/layerSelection';
import type { Step } from '../../frameworks/vue/structure';

const props = defineProps<{
    focused: boolean
    page: Page
    selection: string[]
    activeSlot: string
    dropSlot?: Destination
    selected: string
    childId: string
    pointed?: SelectionTarget
}>();
const emit = defineEmits<{
    pick: [id: string, child: string]
    pickSlot: [id: string, name: string]
    toggleLayer: [id: string]
    updateRow: [id: string, key: RowEdit, name?: string]
    moveTemplate: [row: SelectionTarget, steps: Step[]]
    moveLayers: [ids: string[], dest: Destination]
    context: [event: MouseEvent, target: SelectionTarget]
    edit: []
    hover: [target?: SelectionTarget]
}>();
const icons = {
    frame: Scan,
    rect: Square,
    circle: Circle,
    image: Image,
    text: Type,
    vue: Diamond,
    card: Diamond,
};
function siteIcon(c: ChildView) {
    if (! c.element) return Diamond;
    if (c.name === 'img') return Image;
    if (c.texts.length || /^h[1-6]$/.test(c.name)) return Type;
    return c.name === 'main' ? PanelTop : Rows3;
}
type Row = SelectionTarget & {
    key: string
    parent?: string
    name: string
    hint?: string
    icon: typeof Diamond
    title: string
    depth: number
    branch: boolean
    frame?: boolean
    outlet?: string
    dim?: boolean
    fixed?: boolean
    hidden?: boolean
    locked?: boolean
    inherited?: boolean
    blocked?: boolean
}
const tree = ref<HTMLElement>();
const folded = ref(new Set<string>());
// Linked viewports have one disclosure state. Template ids are local to a preview.
const rows = computed(() => {
    const list: Row[] = [];
    const lookup = new Map<string, Row>();
    function append(row: Omit<Row, 'depth' | 'branch'>) {
        const parent = row.parent && lookup.get(row.parent);
        if (parent) parent.branch = true;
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
    for (const n of layerRows(props.page, props.selected)) {
        const key = n.linked || n.id;
        const name = n.kind === 'text' && n.name === 'Text' ? n.text : n.name;
        append({
            key,
            parent:
                n.slotName && lookup.has(n.parent + '/slot/' + n.slotName)
                    ? n.parent + '/slot/' + n.slotName
                    : (n.parent ?? undefined),
            layer: n.id,
            child: '',
            name,
            title: n.source?.path ?? name,
            hint: n.linked ? 'All sizes' : '',
            icon: n.group ? Group : icons[n.kind],
            frame: n.kind === 'frame',
            fixed: props.focused && ! n.parent,
            hidden: n.hidden,
            locked: n.locked,
        });
        const entry =
            n.source && ! n.linked && ! n.id.startsWith('definition-')
                ? previewFor(n.source)?.entry
                : undefined;
        const slots = entry?.slots;
        for (const outlet of Object.keys(slots ?? {})) {
            const filled = props.page.nodes.some(
                (child) => child.parent === n.id && child.slotName === outlet,
            );
            const label = n.source?.slots?.[outlet] ?? slotInitial(entry, outlet, filled);
            append({
                key: key + '/slot/' + outlet,
                parent: key,
                layer: n.id,
                child: '',
                outlet,
                name: (outlet === 'default' ? 'Default' : outlet) + ' slot',
                icon: SquareDashed,
                title: 'Drop layers here or select to paste',
                hint: label || (filled ? '' : 'Empty'),
            });
        }
        for (const c of childViews.get(n.id) ?? []) {
            append({
                key: key + '/' + c.id,
                parent: c.parentId ? key + '/' + c.parentId : key,
                layer: n.id,
                child: c.id,
                dim: !! slots,
                icon: siteIcon(c),
                name: c.name,
                title: c.name + ' · line ' + c.line,
                hint:
                    c.element?.label ??
                    c.slotLabel ??
                    String(c.fields.find((f) => f.kind === 'string')?.initial ?? ''),
            });
        }
    }
    // Projected children are stored on their instance, but appear under their outlet.
    const groups = new Map<string | undefined, Row[]>();
    for (const row of list) {
        const parent = row.parent && lookup.has(row.parent) ? row.parent : undefined;
        if (! groups.has(parent)) groups.set(parent, []);
        groups.get(parent)!.push(row);
    }
    // Match the reading order around the label, even when the last drop was on its left.
    const first = new Set(props.page.nodes.filter((n) => n.beforeText).map((n) => n.id));
    for (const [key, items] of groups) {
        if (! key || ! lookup.get(key)?.outlet) continue;
        items.sort((a, b) => Number(first.has(b.layer)) - Number(first.has(a.layer)));
    }
    function flatten(parent?: string): Row[] {
        return (groups.get(parent) ?? []).flatMap((row) => [row, ...flatten(row.key)]);
    }
    return { list: flatten(), lookup };
});
const branches = computed(() => rows.value.list.filter((r) => r.branch));
const visible = computed(() => {
    const hidden = new Set<string>();
    return rows.value.list.filter((r) => {
        if (r.parent && (hidden.has(r.parent) || folded.value.has(r.parent))) {
            hidden.add(r.key);
            return false;
        }
        return true;
    });
});
function toggle(key: string) {
    if (folded.value.has(key)) folded.value.delete(key);
    else folded.value.add(key);
}
function toggleAll() {
    folded.value = folded.value.size ? new Set() : new Set(branches.value.map((r) => r.key));
}
const active = computed(
    () =>
        rows.value.list.find(
            (r) =>
                r.layer === props.selected &&
                r.child === props.childId &&
                (r.outlet ?? '') === props.activeSlot,
        )?.key,
);
watch(
    active,
    async (key) => {
        if (! key) return;
        reveal(rows.value.lookup.get(key));
        await nextTick();
        tree.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    },
    { immediate: true },
);
onUnmounted(() => emit('hover'));
const rename = ref<{ key: string; value: string }>();
async function startRename(r: Row) {
    if (r.outlet || r.child || r.blocked || r.fixed) return;
    rename.value = { key: r.key, value: r.name };
    await nextTick();
    tree.value?.querySelector<HTMLInputElement>('.tree-name')?.select();
}
function finishRename(r: Row) {
    const value = rename.value;
    rename.value = undefined;
    if (value?.key === r.key && value.value !== r.name) emit('updateRow', r.layer, 'name', value.value);
}
function onKey(e: KeyboardEvent) {
    if (
        e.key !== 'F2' ||
        ! active.value ||
        ! tree.value?.offsetWidth ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLOptionElement ||
        document.querySelector('dialog[open]')
    )
        return;
    const row = rows.value.lookup.get(active.value);
    if (! row || row.child || row.fixed || dragging.value.length) return;
    e.preventDefault();
    reveal(row);
    void startRename(row);
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
function reveal(row?: Row) {
    while (row?.parent) {
        folded.value.delete(row.parent);
        row = rows.value.lookup.get(row.parent);
    }
}
const drag = useInspectorDrag();
type Cue = {
    steps?: Step[]
    dest: Destination
    key?: string
    edge: 'before' | 'after' | 'inside' | 'canvas'
    depth: number
}
const cue = ref<Cue>();
const dragging = ref<string[]>([]);
let suppressClick = false;
function toggleFlag(r: Row, key: 'hidden' | 'locked') {
    emit('hover');
    emit('updateRow', r.layer, key);
}
function openMenu(e: MouseEvent, r: Row) {
    if (r.blocked) return;
    if (r.outlet) emit('pickSlot', r.layer, r.outlet);
    else if (props.activeSlot && props.selected === r.layer) emit('pick', r.layer, r.child);
    emit('context', e, { layer: r.layer, child: r.child });
}
function choose(e: MouseEvent, r: Row) {
    if (suppressClick && e.detail) return;
    if (r.outlet) return emit('pickSlot', r.layer, r.outlet);
    if (e.shiftKey && ! r.child) emit('toggleLayer', r.layer);
    else emit('pick', r.layer, r.child);
}
function templateDestination(e: PointerEvent, source: Row): Cue | undefined {
    const line = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.tree-line');
    if (! line || ! tree.value?.contains(line)) return;
    const target = rows.value.lookup.get(line.dataset.key!);
    if (! target?.child || target.layer !== source.layer || target.blocked) return;
    const instance = props.page.nodes.find((n) => n.id === source.layer)?.source;
    const entry = instance?.vite && previewFor(instance)?.entry;
    if (! entry) return;
    const b = line.getBoundingClientRect();
    const ratio = (e.clientY - b.y) / b.height;
    const container = entry.elements.find((el) => el.id === target.child)?.tree?.close !== undefined;
    const edge = container && ratio > 0.24 && ratio < 0.76 ? 'inside' : ratio < 0.5 ? 'before' : 'after';
    const steps = moveSteps(entry, source.child, target.child, edge);
    if (! steps) return;
    const list = visible.value;
    let i = list.indexOf(target);
    if (edge === 'after') while (list[i + 1]?.depth > target.depth) i ++;
    return { steps, edge, key: list[i].key, depth: target.depth, dest: { parent: null } };
}
function destination(e: PointerEvent): Cue | undefined {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (! target || ! tree.value?.contains(target)) return;
    const line = target.closest<HTMLElement>('.tree-line');
    if (! line) return props.focused ? undefined : { edge: 'canvas', dest: { parent: null }, depth: 0 };
    const row = rows.value.lookup.get(line.dataset.key!);
    if (! row || row.child || dragging.value.includes(row.layer)) return;
    if (row.outlet)
        return {
            key: row.key,
            depth: row.depth,
            edge: 'inside',
            dest: { parent: row.layer, slotName: row.outlet },
        };
    const bounds = line.getBoundingClientRect();
    const offset = (e.clientY - bounds.y) / bounds.height;
    if (row.frame && (row.fixed || (offset > 0.24 && offset < 0.76))) {
        return { key: row.key, depth: row.depth, edge: 'inside', dest: { parent: row.layer } };
    }
    if (row.fixed) return;
    const parentRow = row.parent && rows.value.lookup.get(row.parent);
    const slotName = parentRow ? parentRow.outlet : undefined;
    const parent = parentRow && parentRow.outlet ? parentRow.layer : (row.parent ?? null);
    const beforeText = slotName
        ? props.page.nodes.find((n) => n.id === row.layer)?.beforeText
        : undefined;
    if (offset < 0.5)
        return {
            key: row.key,
            depth: row.depth,
            edge: 'before',
            dest: { parent, slotName, beforeText, before: row.layer },
        };
    // Place the line below the entire expanded branch, including preview rows.
    const list = visible.value;
    let i = list.indexOf(row) + 1;
    while (i < list.length && list[i].depth > row.depth) i ++;
    const next = list
        .slice(i)
        .find((item) => item.parent === row.parent && ! dragging.value.includes(item.layer));
    return {
        key: list[i - 1].key,
        depth: row.depth,
        edge: 'after',
        dest: { parent, slotName, beforeText, before: next?.layer },
    };
}
function beginDrag(e: PointerEvent, r: Row) {
    suppressClick = false;
    if (e.button !== 0 || r.outlet || r.fixed || r.blocked) return;
    if (r.child && ! props.page.nodes.find((n) => n.id === r.layer)?.source?.vite) return;
    const ids = props.selection.includes(r.layer) ? props.selection : [r.layer];
    let scroll = 0;
    function move(ev: PointerEvent) {
        cancelAnimationFrame(scroll);
        if (! dragging.value.length) {
            if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
            dragging.value = r.child ? [r.key] : ids;
            suppressClick = true;
            emit('hover');
        }
        if (r.child) cue.value = templateDestination(ev, r);
        else {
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
        )
            return;
        const speed = ev.clientY < box.top + 22 ? - 5 : ev.clientY > box.bottom - 22 ? 5 : 0;
        if (speed)
            scroll = requestAnimationFrame(() => {
                const before = pane.scrollTop;
                pane.scrollTop += speed;
                if (before !== pane.scrollTop) move(ev);
            });
    }
    drag(e, move, (abort) => {
        cancelAnimationFrame(scroll);
        const steps = cue.value?.steps;
        const dest = cue.value?.dest;
        cue.value = undefined;
        dragging.value = [];
        if (! abort && steps) emit('moveTemplate', { layer: r.layer, child: r.child }, steps);
        else if (! abort && dest) {
            if (dest.parent) folded.value.delete(dest.parent);
            emit('moveLayers', ids, dest);
            void nextTick(() =>
                tree.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }),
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
        :tooltip="folded.size ? 'Expand all layers' : 'Collapse all layers'"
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
          :aria-label="(folded.has(r.key) ? 'Expand ' : 'Collapse ') + r.name"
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
            pointed: !r.outlet && r.layer === pointed?.layer && r.child === pointed.child,
          }"
          :aria-current="active === r.key ? 'true' : undefined"
          :tooltip="r.title"
          @pointerdown="beginDrag($event, r)"
          @click="choose($event, r)"
          @dblclick="r.child ? emit('edit') : startRename(r)"
        >
          <component
            :is="r.icon"
            :class="{ pink: r.icon === Diamond }"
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
            :aria-label="(r.locked ? 'Unlock ' : 'Lock ') + r.name"
            :tooltip="r.locked ? 'Unlock layer' : 'Lock layer'"
            @click="toggleFlag(r, 'locked')"
          >
            <LockKeyhole v-if="r.locked" /><LockKeyholeOpen v-if="! (r.locked)" />
          </ToolButton>
          <ToolButton
            variant="icon"
            class="row-control"
            :class="{ persistent: r.hidden }"
            :aria-label="(r.hidden ? 'Show ' : 'Hide ') + r.name"
            :tooltip="r.hidden ? 'Show on canvas' : 'Hide on canvas'"
            @click="toggleFlag(r, 'hidden')"
          >
            <EyeOff v-if="r.hidden" /><Eye v-if="! (r.hidden)" />
          </ToolButton>
        </template>
      </TreeRow>
      <div
        v-if="dragging.length && !focused && !rows.lookup.get(dragging[0])?.child"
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
