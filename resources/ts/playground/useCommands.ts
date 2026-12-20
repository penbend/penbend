import {
    ArrowDown,
    ArrowUp,
    Circle,
    Clipboard,
    ClipboardPaste,
    Code2,
    Columns2,
    Component,
    Copy,
    CopyPlus,
    CornerUpLeft,
    Diamond,
    EyeOff,
    File,
    FolderOpen,
    Group,
    Image,
    Layers,
    LockKeyhole,
    Maximize2,
    Paintbrush,
    PaintBucket,
    Palette,
    PenLine,
    Redo2,
    Scan,
    Scissors,
    Search,
    Square,
    Sun,
    Trash2,
    Type,
    Undo2,
    Ungroup,
} from '@lucide/vue';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';

import { editInstance } from '../preview/instanceChanges';
import { activate, childViews, keyFor, previewFor, previews } from '../preview/session';
import { capturePaint, pastePaint } from '../preview/styleClipboard';
import { localCatalog, renderVite } from '../preview/vite';
import { editRow } from './layerActions';
import { children, copy, type Instance, type Layer, node, type Page, type Point } from './model';
import {
    type Clip,
    copyLayers,
    pasteLayers,
    pasteStyle,
    unwrapSelection,
    wrapFlexSelection,
    wrapSelection,
} from './selectionEdits';

import type { MenuAction as Action } from '../design-system/lib/commands';
import type { SelectionTarget } from './layerSelection';
import type { useCanvas } from './useCanvas';

type Canvas = ReturnType<typeof useCanvas>
type Hooks = {
    blocked: () => boolean
    rename: () => void
    editDefinition: () => void
    duplicateChild: () => void
    wrapChild: (flex: boolean) => void
    scope: () => string
    reorder: (kind: 'up' | 'down' | 'remove') => void
    adjacent: () => { up?: unknown; down?: unknown } | undefined
    canExtract: () => boolean
    extract: () => void
    canExplore: () => boolean
    explore: () => void
    canWrap: () => boolean
    tab: (tab: string, filter?: string) => void
    vue: () => void
    toggleTheme: () => void
    insert: (source: Instance, page: boolean) => void
}
// Survive a canvas switch without serializing source drafts onto the OS clipboard.
const clipboard = shallowRef<Clip>();
let sourceCanvas = '';
let lastPaste: { canvas: string; ids: string[] } | undefined;
const vuePaint = shallowRef<ReturnType<typeof capturePaint>>();
const paint = shallowRef<{ style: Layer; tokens: Page['tokens'] }>();
export function useCommands(c: Canvas, hooks: Hooks) {
    const menu = shallowRef<{ palette: boolean; x: number; y: number; at?: Point }>();
    const loading = ref(false);
    let disposed = false;
    const blocked = () =>
        c.interacting() ||
        c.library.value ||
        c.modal.value ||
        c.editing.value ||
        loading.value ||
        hooks.blocked();
    function palette() {
        if (! blocked()) menu.value = { palette: true, x: 0, y: 0 };
    }
    function context(e: MouseEvent, target?: SelectionTarget) {
        const el = e.target as Element;
        if (el.closest('textarea,input,select,.float,.blank-tools')) return;
        e.preventDefault();
        if (blocked()) return;
        const hit = target ?? c.targetAt(el, e.metaKey || e.ctrlKey ? 'deep' : 'shallow');
        if (! hit) c.pick('');
        else if (hit.child || c.childId.value || ! c.selection.value.includes(hit.layer))
            c.pick(hit.layer, hit.child);
        c.point();
        menu.value = {
            palette: false,
            x: e.clientX,
            y: e.clientY,
            at: target ? undefined : c.position(e),
        };
    }
    function wrap(mode: 'group' | 'frame' | 'flex') {
        let id: string | undefined;
        c.change((d) => {
            id =
                mode === 'flex'
                    ? wrapFlexSelection(d, c.selection.value, c.measure)
                    : wrapSelection(d, c.selection.value, mode === 'group', c.measure);
        });
        if (id) c.pick(id);
    }
    function unwrap() {
        let ids: string[] = [];
        c.change((d) => {
            ids = unwrapSelection(d, c.selected.value, c.measure);
        });
        c.pickMany(ids);
    }
    function copySelection(cut = false) {
        sourceCanvas = c.activeCanvas.value.id;
        lastPaste = undefined;
        clipboard.value = copyLayers(c.basePage.value, c.selection.value, c.measure);
        if (cut) c.remove();
        else
            c.toast('Copied ' + c.selection.value.length + ' ' + (c.multiple.value ? 'layers' : 'layer'));
    }
    function paste(exact: boolean, point?: Point) {
        const clip = clipboard.value;
        if (! clip) return;
        const active = c.layer.value;
        const canvas = c.activeCanvas.value.id;
        const original =
            sourceCanvas === canvas && clip.nodes.some((n) => ! n.parent && n.id === active?.id);
        const repeated =
            lastPaste?.canvas === canvas &&
            lastPaste.ids.length === c.selection.value.length &&
            lastPaste.ids.every((id) => c.selection.value.includes(id));
        const previous = repeated ? c.measure(lastPaste!.ids[0]) : undefined;
        const outlet = ! exact && active && ! original && ! c.multiple.value ? c.slotFor(active) : undefined;
        const parent =
            outlet && active
                ? active.id
                : active?.kind === 'frame' &&
                    ! active.group &&
                    ! c.multiple.value &&
                    ! exact &&
                    ! original &&
                    ! repeated
                  ? active.id
                  : (active?.parent ?? (c.focus.value ? c.page.value.nodes[0].id : null));
        const container = parent ? c.measure(parent) : undefined;
        const origin = clip.origin;
        const stage = c.stage.value!.getBoundingClientRect();
        const center = c.position({
            clientX: stage.left + stage.width / 2,
            clientY: stage.top + stage.height / 2,
        });
        const dest =
            point ??
            (previous
                ? {
                      x: origin.x + previous.x - clip.nodes[0].x + 24,
                      y: origin.y + previous.y - clip.nodes[0].y + 24,
                  }
                : container && active?.id === parent
                  ? { x: container.x + 16, y: container.y + 16 }
                  : undefined);
        const far =
            Math.abs(origin.x - center.x) * c.scale.value > stage.width / 2 ||
            Math.abs(origin.y - center.y) * c.scale.value > stage.height / 2;
        const delta = exact
            ? { x: 0, y: 0 }
            : dest
              ? { x: dest.x - origin.x, y: dest.y - origin.y }
              : far
                ? {
                      x: Math.round(center.x - origin.x - origin.w / 2),
                      y: Math.round(center.y - origin.y - origin.h / 2),
                  }
                : { x: 24, y: 24 };
        let ids: string[] = [];
        c.change((d) => {
            ids = pasteLayers(d, clip, parent, {
                x: delta.x - (container?.x ?? 0),
                y: delta.y - (container?.y ?? 0),
            });
            const owner = node(d, parent);
            if (owner?.source) {
                const name = outlet ?? active?.slotName;
                if (! name) return;
                for (const id of ids) node(d, id)!.slotName = name;
                c.fitSlot(owner);
            }
        });
        lastPaste = { canvas, ids };
        c.tool();
        c.pickMany(ids);
        if (exact && far) c.fit();
    }
    async function insert(source: Instance, isPage: boolean) {
        if (loading.value) return;
        loading.value = true;
        const current = c.activeCanvas.value.id;
        try {
            const result = previews.get(keyFor(source)) ?? (await renderVite(source, isPage));
            if (
                disposed ||
                current !== c.activeCanvas.value.id ||
                c.focus.value ||
                (source.vite && source.vite !== localCatalog.value?.id)
            )
                return;
            activate(result);
            hooks.insert(source, isPage);
        } catch (error) {
            c.toast(String(error).slice(0, 160));
        } finally {
            loading.value = false;
        }
    }
    const actions = computed(() => {
        const list: Action[] = [];
        const n = c.layer.value,
            ids = c.selection.value,
            d = c.page.value,
            focus = c.focus.value;
        const many = c.multiple.value,
            root = !! focus && ! n?.parent;
        const child =
            c.childId.value && childViews.get(c.selected.value)?.find((v) => v.id === c.childId.value);
        const at = menu.value?.at;
        const add = (
            label: string,
            icon: typeof Copy,
            run: () => void,
            key?: string,
            group = 'Edit',
            disabled = false,
        ) => list.push({ label, icon, run, key, group, disabled });
        if (n?.source && ! child && ! many) {
            const names = Object.keys(c.outlets(n) ?? {});
            const name = c.activeSlot.value;
            if (names.length)
                add(name ? 'Reset ' + name + ' slot' : 'Reset slots', Undo2, () =>
                    c.resetSlot(n.id, name),
                );
        }
        if (hooks.canExplore()) add('Explore variants', Diamond, hooks.explore);
        if (hooks.canExtract()) add('Create component', Component, hooks.extract, '⌘⌥K');
        if (child) {
            if (child.componentPath && ! focus) add('Edit component', Diamond, hooks.editDefinition);
            if (child.element && n?.source) {
                const el = child.element;
                const source = n.source;
                const values = source.nested?.[child.id];
                add(
                    'Copy style',
                    Paintbrush,
                    () => {
                        paint.value = undefined;
                        vuePaint.value = capturePaint(el, values);
                        c.toast('Vue style copied');
                    },
                    '⌘⌥C',
                    'Style',
                );
                add(
                    'Paste style',
                    PaintBucket,
                    () => {
                        const changes = pastePaint(vuePaint.value!, el, hooks.scope(), values);
                        if (Object.keys(changes).length)
                            c.patch({ source: editInstance(source, child.id, changes) });
                        else c.toast('No compatible style changes at this breakpoint.');
                    },
                    '⌘⌥V',
                    'Style',
                    ! vuePaint.value,
                );
            }
            if (hooks.canWrap()) {
                const neighbors = hooks.adjacent();
                if (neighbors?.up) add('Move earlier', ArrowUp, () => hooks.reorder('up'), '⌘[');
                if (neighbors?.down) add('Move later', ArrowDown, () => hooks.reorder('down'), '⌘]');
                add('Duplicate layer', CopyPlus, hooks.duplicateChild, '⌘D');
                add('Wrap in a div', Group, () => hooks.wrapChild(false), '⇧F');
                add('Wrap in flex', Columns2, () => hooks.wrapChild(true), '⇧A');
                add('Remove layer', Trash2, () => hooks.reorder('remove'), undefined, 'Edit');
            }
            add('Select ' + n!.name, Layers, () => c.pick(n!.id));
        } else {
            if (n) {
                if (! root) add('Cut', Scissors, () => copySelection(true), '⌘X');
                add('Copy', Copy, () => copySelection(), '⌘C');
            }
            if (! focus || ! focus.saved) {
                add('Paste', Clipboard, () => paste(false, at), '⌘V', 'Edit', ! clipboard.value);
                add('Paste in place', ClipboardPaste, () => paste(true), '⌘⇧V', 'Edit', ! clipboard.value);
            }
            if (n && ! root) {
                add('Duplicate', CopyPlus, c.duplicate, '⌘D');
                if (! many) add('Rename', PenLine, hooks.rename, 'F2');
            }
            if (n && ! n.source) {
                if (! many)
                    add(
                        'Copy style',
                        Paintbrush,
                        () => {
                            vuePaint.value = undefined;
                            paint.value = { style: copy(n), tokens: copy(d.tokens) };
                            c.toast('Style copied');
                        },
                        '⌘⌥C',
                        'Style',
                    );
                add(
                    'Paste style',
                    PaintBucket,
                    () => {
                        const p = paint.value!;
                        c.change((page) => pasteStyle(page, ids, p.style, p.tokens, c.breakpoint.value));
                    },
                    '⌘⌥V',
                    'Style',
                    ! paint.value,
                );
            }
            if (n && ! root) {
                const peers = children(d, n.parent);
                const allow =
                    ids.every((id) => ! node(d, id)?.linked) &&
                    (! n.parent || (! n.slotName && node(d, n.parent)?.layout === 'free'));
                if (allow) {
                    add('Group selection', Group, () => wrap('group'), '⌘G', 'Arrange');
                    add('Frame selection', Scan, () => wrap('frame'), '⇧F', 'Arrange');
                    add('Wrap in flex', Columns2, () => wrap('flex'), '⇧A', 'Arrange');
                }
                if (! many) {
                    if (n.group)
                        add(
                            'Convert to frame',
                            Scan,
                            () =>
                                c.change((page) => {
                                    const layer = node(page, n.id)!;
                                    delete layer.group;
                                    if (layer.name === 'Group') layer.name = 'Frame';
                                }),
                            undefined,
                            'Arrange',
                        );
                    if (n.kind === 'frame' && children(d, n.id).length)
                        add(n.group ? 'Ungroup' : 'Remove frame', Ungroup, unwrap, '⌘⇧G', 'Arrange');
                    add(
                        'Bring forward',
                        ArrowUp,
                        () => c.order(1),
                        '⌘]',
                        'Arrange',
                        peers.at(- 1)?.id === n.id,
                    );
                    add(
                        'Send backward',
                        ArrowDown,
                        () => c.order(- 1),
                        '⌘[',
                        'Arrange',
                        peers[0]?.id === n.id,
                    );
                }
                for (const flag of ['hidden', 'locked'] as const)
                    add(
                        flag === 'hidden' ? 'Hide' : 'Lock',
                        flag === 'hidden' ? EyeOff : LockKeyhole,
                        () => c.change((page) => ids.forEach((id) => editRow(page, id, flag))),
                        undefined,
                        'Layer',
                    );
                list.push({
                    label: 'Delete',
                    icon: Trash2,
                    run: c.remove,
                    key: '⌫',
                    group: 'Layer',
                    danger: true,
                });
            }
        }
        if (! n || menu.value?.palette || ! menu.value) {
            add('Undo', Undo2, () => c.undo(- 1), '⌘Z', 'Canvas', ! c.h.value.past.length);
            add('Redo', Redo2, () => c.undo(1), '⌘⇧Z', 'Canvas', ! c.h.value.future.length);
            add('Fit all', Maximize2, c.fit, '1', 'Canvas');
        }
        if (! menu.value?.palette) {
            add('Search commands', Search, palette, '⌘K', 'Tools');
            return list;
        }
        if (focus) add('Return to page', CornerUpLeft, c.exitFocus, 'Esc', 'Canvas');
        if (! focus?.saved) {
            for (const [kind, label, icon, key] of [
                ['frame', 'Frame', Scan, 'F'],
                ['rect', 'Rectangle', Square, 'R'],
                ['circle', 'Ellipse', Circle, 'O'],
                ['text', 'Text', Type, 'T'],
                ['image', 'Image', Image, 'I'],
            ] as const)
                add('Draw ' + label, icon, () => c.tool(kind), key, 'Tools');
        }
        add('Toggle appearance', Sun, hooks.toggleTheme, undefined, 'View');
        add('Show layers', Layers, () => hooks.tab('Design'), undefined, 'View');
        if (! focus) {
            add('Project library', FolderOpen, () => (c.library.value = true), undefined, 'Project');
            add('Components', Diamond, () => hooks.tab('Components'), undefined, 'Project');
            add('Theme tokens', Palette, () => hooks.tab('Theme'), undefined, 'Project');
            if (d.nodes.length) add('Review or export Vue', Code2, hooks.vue, undefined, 'Project');
            const seen = new Set<string>();
            const file = (source: Instance, isPage: boolean) => {
                if (seen.has(keyFor(source))) return;
                seen.add(keyFor(source));
                list.push({
                    label: source.path.split('/').at(- 1)!,
                    detail: source.path,
                    icon: isPage ? File : Diamond,
                    group: isPage ? 'Pages' : 'Components',
                    run: () => void insert(source, isPage),
                });
            };
            const catalog = localCatalog.value;
            if (catalog)
                for (const e of catalog.entries)
                    if (e.type === 'page' || e.type === 'component')
                        file(
                            { vite: catalog.id, path: e.path, stylesheet: catalog.css, values: {} },
                            e.type === 'page',
                        );
            for (const p of previews.values()) file(p.source, p.isPage);
            list.push({
                label: 'PlaceCard',
                detail: 'Sample',
                icon: Diamond,
                group: 'Components',
                run: () => c.addCentered('card'),
            });
            const token = (label: string, color: string, project = false) =>
                list.push({
                    label,
                    color,
                    group: 'Tokens',
                    icon: Palette,
                    detail: project ? 'Project · ' + color : 'Canvas · ' + color,
                    run: () => hooks.tab('Theme', project ? label : label.slice(2)),
                });
            for (const [k, v] of Object.entries(d.tokens)) token('--' + k, v);
            const added = new Set<string>();
            for (const item of d.nodes) {
                if (! item.source?.vite) continue;
                const project = item.source.vite;
                for (const [k, v] of Object.entries({
                    ...previewFor(item.source)?.colors,
                    ...d.viteTokens?.[project],
                })) {
                    if (v.startsWith('#') && ! added.has(project + k)) token(k, v, true);
                    added.add(project + k);
                }
            }
        }
        return list;
    });
    function keydown(e: KeyboardEvent) {
        const command = e.metaKey || e.ctrlKey;
        const shifted = ! command && ! e.altKey && e.shiftKey && (e.code === 'KeyF' || e.code === 'KeyA');
        if (
            menu.value ||
            blocked() ||
            (! command && ! shifted) ||
            (e.target instanceof Element &&
                (e.target.closest('dialog') ||
                    ((e.code !== 'KeyK' || e.altKey) &&
                        e.target.closest('input,textarea,select,[contenteditable=true]'))))
        )
            return;
        const key =
            (command ? '⌘' : '') +
            (e.altKey ? '⌥' : '') +
            (e.shiftKey ? '⇧' : '') +
            (e.code.startsWith('Key') ? e.code.slice(3) : e.key.toUpperCase());
        if (
            ! [
                '⌘K',
                '⌘⌥K',
                '⌘G',
                '⌘⇧G',
                '⌘⌥G',
                '⇧F',
                '⇧A',
                '⌘C',
                '⌘X',
                '⌘V',
                '⌘⇧V',
                '⌘⌥C',
                '⌘⌥V',
                '⌘[',
                '⌘]',
            ].includes(key)
        )
            return;
        const action = actions.value.find((a) =>
            key === '⌘⌥G' ? a.key === '⇧F' && ! c.childId.value : a.key === key,
        );
        if (! action) return;
        e.preventDefault();
        e.stopPropagation();
        if (! action.disabled && ! e.repeat) action.run();
    }
    onMounted(() => window.addEventListener('keydown', keydown, true));
    onUnmounted(() => {
        disposed = true;
        window.removeEventListener('keydown', keydown, true);
    });
    return { menu, actions, palette, context, loading };
}
