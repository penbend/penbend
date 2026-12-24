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
    ImagePlus,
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
import {
    computed,
    type ComputedRef,
    onMounted,
    onUnmounted,
    type Ref,
    ref,
    type ShallowRef,
    shallowRef,
} from 'vue';
import { useI18n } from 'vue-i18n';

import { templateId } from '../core/instanceChanges';
import { editRow } from '../core/layerActions';
import {
    children,
    copy,
    type Instance,
    type Layer,
    node,
    type Page,
    type Point,
} from '../core/model';
import {
    type Clip,
    copyLayers,
    pasteLayers,
    pasteStyle,
    unwrapSelection,
    wrapFlexSelection,
    wrapSelection,
} from '../core/selectionEdits';
import { errorMessage } from '../core/utilities';
import { editable } from './componentFocus';
import { boxFor, editStyles } from './inspector/boxModel';
import { capturePaint, pastePaint } from './inspector/styleClipboard';
import { activate, childViews, keyFor, previewFor, previews } from './preview/session';
import { localCatalog, renderVite } from './preview/vite';

import type { SelectionTarget } from '../core/layerSelection';
import type { Canvas } from './canvas/useCanvas';
import type { MenuAction as Action } from './controls';
import type { Images } from './useImages';

interface Hooks {
    blocked: () => boolean;
    rename: () => void;
    editComponent: () => void;
    duplicateChild: () => void;
    wrapChild: (flex: boolean) => void;
    scope: () => string;
    reorder: (kind: 'up' | 'down' | 'remove') => void;
    adjacent: () => { up?: unknown; down?: unknown } | undefined;
    canExtract: () => boolean;
    extract: () => void;
    canExplore: () => boolean;
    explore: () => void;
    canWrap: () => boolean;
    tab: (tab: string, filter?: string) => void;
    vue: () => void;
    toggleTheme: () => void;
    insert: (source: Instance, page: boolean) => void;
    images: Images;
}

// Survive a canvas switch without serializing source drafts onto the OS clipboard.
const clipboard = shallowRef<Clip>();
let sourceCanvas = '';
let lastPaste: { canvas: string; ids: string[] } | undefined;
const vuePaint = shallowRef<ReturnType<typeof capturePaint>>();
const paint = shallowRef<{ style: Layer; tokens: Page['tokens'] }>();

export interface CommandMenuState {
    menu: ShallowRef<{ palette: boolean; x: number; y: number; at?: Point } | undefined>;
    actions: ComputedRef<Action[]>;
    palette: () => void;
    context: (event: MouseEvent, target?: SelectionTarget) => void;
    loading: Ref<boolean>;
    // Put the selected layers in a new flex frame.
    wrap: () => void;
}

export function useCommands(currentCanvas: Canvas, hooks: Hooks): CommandMenuState {
    const { t } = useI18n();
    const menu = shallowRef<{ palette: boolean; x: number; y: number; at?: Point }>();
    const loading = ref(false);
    let disposed = false;

    function blocked(): string | boolean {
        return (
            currentCanvas.interacting() ||
            currentCanvas.library.value ||
            currentCanvas.modal.value ||
            currentCanvas.editing.value ||
            loading.value ||
            hooks.blocked()
        );
    }

    function palette(): void {
        if (! blocked()) {
            menu.value = { palette: true, x: 0, y: 0 };
        }
    }

    function context(event: MouseEvent, target?: SelectionTarget): void {
        const element = event.target as Element;

        if (element.closest('textarea,input,select,.float,.blank-tools')) {
            return;
        }

        event.preventDefault();

        if (blocked()) {
            return;
        }

        const hit =
            target ??
            currentCanvas.targetAt(element, event.metaKey || event.ctrlKey ? 'deep' : 'shallow');

        if (! hit) {
            currentCanvas.pick('');
        } else if (
            hit.child ||
            currentCanvas.childId.value ||
            ! currentCanvas.selection.value.includes(hit.layer)
        ) {
            currentCanvas.pick(hit.layer, hit.child);
        }

        currentCanvas.point();
        menu.value = {
            palette: false,
            x: event.clientX,
            y: event.clientY,
            at: target ? undefined : currentCanvas.position(event),
        };
    }

    function wrap(mode: 'group' | 'frame' | 'flex'): void {
        let id: string | undefined;
        currentCanvas.change((page) => {
            id =
                mode === 'flex'
                    ? wrapFlexSelection(page, currentCanvas.selection.value, currentCanvas.measure)
                    : wrapSelection(
                          page,
                          currentCanvas.selection.value,
                          mode === 'group',
                          currentCanvas.measure,
                      );
        });

        if (id) {
            currentCanvas.pick(id);
        }
    }

    function unwrap(): void {
        let ids: string[] = [];
        currentCanvas.change((page) => {
            ids = unwrapSelection(page, currentCanvas.selected.value, currentCanvas.measure);
        });
        currentCanvas.pickMany(ids);
    }

    function copySelection(cut = false): void {
        sourceCanvas = currentCanvas.activeCanvas.value.id;
        lastPaste = undefined;
        clipboard.value = copyLayers(
            currentCanvas.basePage.value,
            currentCanvas.selection.value,
            currentCanvas.measure,
        );

        // The last copy wins. An older image on the clipboard must not come back at the next paste.
        const names = currentCanvas.selection.value.map(
            (id) => node(currentCanvas.basePage.value, id)?.name,
        );
        void navigator.clipboard?.writeText(names.join('\n')).catch(() => {});

        if (cut) {
            currentCanvas.remove();
        } else {
            currentCanvas.toast(t('copiedLayers', currentCanvas.selection.value.length));
        }
    }

    function paste(exact: boolean, point?: Point): void {
        const clip = clipboard.value;

        if (! clip) {
            return;
        }

        const active = currentCanvas.layer.value;
        const canvas = currentCanvas.activeCanvas.value.id;
        const original =
            sourceCanvas === canvas &&
            clip.nodes.some((layer) => ! layer.parent && layer.id === active?.id);
        const repeated =
            lastPaste?.canvas === canvas &&
            lastPaste.ids.length === currentCanvas.selection.value.length &&
            lastPaste.ids.every((id) => currentCanvas.selection.value.includes(id));
        const previous = repeated ? currentCanvas.measure(lastPaste!.ids[0]) : undefined;
        const outlet =
            ! exact && active && ! original && ! currentCanvas.multiple.value
                ? currentCanvas.slotFor(active)
                : undefined;
        let parent;

        if (outlet && active) {
            parent = active.id;
        } else if (
            active?.kind === 'frame' &&
            ! active.group &&
            ! currentCanvas.multiple.value &&
            ! exact &&
            ! original &&
            ! repeated
        ) {
            parent = active.id;
        } else {
            parent =
                active?.parent ??
                (currentCanvas.focus.value ? currentCanvas.page.value.nodes[0].id : null);
        }

        const container = parent ? currentCanvas.measure(parent) : undefined;
        const origin = clip.origin;
        const stage = currentCanvas.stage.value!.getBoundingClientRect();
        const center = currentCanvas.position({
            clientX: stage.left + stage.width / 2,
            clientY: stage.top + stage.height / 2,
        });
        let currentPoint = point;

        if (! currentPoint && previous) {
            currentPoint = {
                x: origin.x + previous.x - clip.nodes[0].x + 24,
                y: origin.y + previous.y - clip.nodes[0].y + 24,
            };
        } else if (! currentPoint && container && active?.id === parent) {
            currentPoint = { x: container.x + 16, y: container.y + 16 };
        }

        const far =
            Math.abs(origin.x - center.x) * currentCanvas.scale.value > stage.width / 2 ||
            Math.abs(origin.y - center.y) * currentCanvas.scale.value > stage.height / 2;
        let delta;

        if (exact) {
            delta = { x: 0, y: 0 };
        } else if (currentPoint) {
            delta = { x: currentPoint.x - origin.x, y: currentPoint.y - origin.y };
        } else if (far) {
            delta = {
                x: Math.round(center.x - origin.x - origin.w / 2),
                y: Math.round(center.y - origin.y - origin.h / 2),
            };
        } else {
            delta = { x: 24, y: 24 };
        }

        let ids: string[] = [];
        currentCanvas.change((page) => {
            ids = pasteLayers(page, clip, parent, {
                x: delta.x - (container?.x ?? 0),
                y: delta.y - (container?.y ?? 0),
            });
            const owner = node(page, parent);

            if (owner?.source) {
                const name = outlet ?? active?.slotName;

                if (! name) {
                    return;
                }

                for (const id of ids) {
                    node(page, id)!.slotName = name;
                }

                currentCanvas.fitSlot(owner);
            }
        });
        lastPaste = { canvas, ids };
        currentCanvas.tool();
        currentCanvas.pickMany(ids);

        if (exact && far) {
            currentCanvas.fit();
        }
    }

    async function insert(source: Instance, isPage: boolean): Promise<void> {
        if (loading.value) {
            return;
        }

        loading.value = true;
        const current = currentCanvas.activeCanvas.value.id;

        try {
            const result = previews.get(keyFor(source)) ?? (await renderVite(source, isPage));

            if (
                disposed ||
                current !== currentCanvas.activeCanvas.value.id ||
                currentCanvas.focus.value ||
                (source.vite && source.vite !== localCatalog.value?.id)
            ) {
                return;
            }

            activate(result);
            hooks.insert(source, isPage);
        } catch (error) {
            currentCanvas.toast(errorMessage(error).slice(0, 160));
        } finally {
            loading.value = false;
        }
    }

    const actions = computed(() => {
        const list: Action[] = [];
        const currentLayer = currentCanvas.layer.value;
        const ids = currentCanvas.selection.value;
        const currentPage = currentCanvas.page.value;
        const focus = currentCanvas.focus.value;
        const many = currentCanvas.multiple.value;
        const root = !! focus && ! currentLayer?.parent;
        const child =
            currentCanvas.childId.value &&
            childViews
                .get(currentCanvas.selected.value)
                ?.find((child) => child.id === currentCanvas.childId.value);
        const at = menu.value?.at;

        function add(
            label: string,
            icon: typeof Copy,
            run: () => void,
            key?: string,
            group = t('edit'),
            disabled = false,
        ): number {
            return list.push({ label, icon, run, key, group, disabled });
        }

        if (currentLayer?.source && ! child && ! many) {
            const names = Object.keys(currentCanvas.outlets(currentLayer) ?? {});
            const name = currentCanvas.activeSlot.value;

            if (names.length) {
                add(name ? t('resetNamedSlot', { name }) : t('resetSlots'), Undo2, () =>
                    currentCanvas.resetSlot(currentLayer.id, name),
                );
            }
        }

        if (hooks.canExplore()) {
            add(t('exploreVariants'), Diamond, hooks.explore);
        }

        if (hooks.canExtract()) {
            add(t('createComponent'), Component, hooks.extract, '⌘⌥K');
        }

        if (child) {
            if (editable(currentLayer?.source, child.componentPath, focus)) {
                add(t('editComponent'), Diamond, hooks.editComponent);
            }

            if (child.element && currentLayer?.source) {
                const currentElement = child.element;
                const source = currentLayer.source;
                const values = source.nested?.[templateId(child.id)];
                add(
                    t('copyStyle'),
                    Paintbrush,
                    () => {
                        paint.value = undefined;
                        vuePaint.value = capturePaint(currentElement, values, boxFor(child)?.code);
                        currentCanvas.toast(t('componentStyleCopied'));
                    },
                    '⌘⌥C',
                    t('style'),
                );
                add(
                    t('pasteStyle'),
                    PaintBucket,
                    () => {
                        const changes = pastePaint(
                            vuePaint.value!,
                            currentElement,
                            hooks.scope(),
                            values,
                            boxFor(child)?.code,
                        );

                        if (Object.keys(changes).length) {
                            currentCanvas.patch({
                                source: editStyles(source, child, changes),
                            });
                        } else {
                            currentCanvas.toast(t('incompatibleStyle'));
                        }
                    },
                    '⌘⌥V',
                    t('style'),
                    ! vuePaint.value,
                );
            }

            if (hooks.canWrap()) {
                const neighbors = hooks.adjacent();

                if (neighbors?.up) {
                    add(t('moveEarlier'), ArrowUp, () => hooks.reorder('up'), '⌘[');
                }

                if (neighbors?.down) {
                    add(t('moveLater'), ArrowDown, () => hooks.reorder('down'), '⌘]');
                }

                add(t('duplicateLayer'), CopyPlus, hooks.duplicateChild, '⌘D');
                add(t('wrapInADiv'), Group, () => hooks.wrapChild(false), '⇧F');
                add(t('wrapInFlex'), Columns2, () => hooks.wrapChild(true), '⇧A');
                add(t('deleteLayer'), Trash2, () => hooks.reorder('remove'), '⌫', t('edit'));
            }

            add(t('selectNamedLayer', { name: currentLayer!.name }), Layers, () =>
                currentCanvas.pick(currentLayer!.id),
            );
        } else {
            if (currentLayer) {
                if (! root) {
                    add(t('cut'), Scissors, () => copySelection(true), '⌘X');
                }

                add(t('copy'), Copy, () => copySelection(), '⌘C');
            }

            if (! focus || ! focus.saved) {
                add(
                    t('paste'),
                    Clipboard,
                    () => paste(false, at),
                    '⌘V',
                    t('edit'),
                    ! clipboard.value,
                );
                add(
                    t('pasteInPlace'),
                    ClipboardPaste,
                    () => paste(true),
                    '⌘⇧V',
                    t('edit'),
                    ! clipboard.value,
                );
            }

            if (hooks.images.available) {
                add(t('addImage'), ImagePlus, () => hooks.images.choose(), undefined, t('edit'));
            }

            if (currentLayer && ! root) {
                add(t('duplicateLayer'), CopyPlus, currentCanvas.duplicate, '⌘D');

                if (! many) {
                    add(t('rename'), PenLine, hooks.rename, 'F2');
                }
            }

            if (currentLayer && ! currentLayer.source) {
                if (! many) {
                    add(
                        t('copyStyle'),
                        Paintbrush,
                        () => {
                            vuePaint.value = undefined;
                            paint.value = {
                                style: copy(currentLayer),
                                tokens: copy(currentPage.tokens),
                            };
                            currentCanvas.toast(t('styleCopied'));
                        },
                        '⌘⌥C',
                        t('style'),
                    );
                }

                add(
                    t('pasteStyle'),
                    PaintBucket,
                    () => {
                        const clipboard = paint.value!;
                        currentCanvas.change((page) =>
                            pasteStyle(
                                page,
                                ids,
                                clipboard.style,
                                clipboard.tokens,
                                currentCanvas.breakpoint.value,
                            ),
                        );
                    },
                    '⌘⌥V',
                    t('style'),
                    ! paint.value,
                );
            }

            if (currentLayer && ! root) {
                const peers = children(currentPage, currentLayer.parent);
                const allow =
                    ids.every((id) => ! node(currentPage, id)?.linked) &&
                    (! currentLayer.parent ||
                        (! currentLayer.slotName &&
                            node(currentPage, currentLayer.parent)?.layout === 'free'));

                if (allow) {
                    add(t('groupSelection'), Group, () => wrap('group'), '⌘G', t('arrange'));
                    add(t('frameSelection'), Scan, () => wrap('frame'), '⇧F', t('arrange'));
                    add(t('wrapInFlex'), Columns2, () => wrap('flex'), '⇧A', t('arrange'));
                }

                if (! many) {
                    if (currentLayer.group) {
                        add(
                            t('convertToFrame'),
                            Scan,
                            () =>
                                currentCanvas.change((page) => {
                                    const layer = node(page, currentLayer.id)!;
                                    delete layer.group;

                                    if (layer.name === 'Group') {
                                        layer.name = 'Frame';
                                    }
                                }),
                            undefined,
                            t('arrange'),
                        );
                    }

                    if (
                        currentLayer.kind === 'frame' &&
                        children(currentPage, currentLayer.id).length
                    ) {
                        add(
                            currentLayer.group ? t('ungroup') : t('removeFrame'),
                            Ungroup,
                            unwrap,
                            '⌘⇧G',
                            t('arrange'),
                        );
                    }

                    add(
                        t('bringForward'),
                        ArrowUp,
                        () => currentCanvas.order(1),
                        '⌘]',
                        t('arrange'),
                        peers.at(-1)?.id === currentLayer.id,
                    );
                    add(
                        t('sendBackward'),
                        ArrowDown,
                        () => currentCanvas.order(-1),
                        '⌘[',
                        t('arrange'),
                        peers[0]?.id === currentLayer.id,
                    );
                }

                for (const flag of ['hidden', 'locked'] as const) {
                    add(
                        flag === 'hidden' ? t('hide') : t('lock'),
                        flag === 'hidden' ? EyeOff : LockKeyhole,
                        () =>
                            currentCanvas.change((page) =>
                                ids.forEach((id) => editRow(page, id, flag)),
                            ),
                        undefined,
                        t('layer'),
                    );
                }

                list.push({
                    label: t('deleteLayer'),
                    icon: Trash2,
                    run: currentCanvas.remove,
                    key: '⌫',
                    group: t('layer'),
                    danger: true,
                });
            }
        }

        if (! currentLayer || menu.value?.palette || ! menu.value) {
            add(
                t('undo'),
                Undo2,
                () => currentCanvas.undo(-1),
                '⌘Z',
                t('canvas2'),
                ! currentCanvas.h.value.past.length,
            );
            add(
                t('redo'),
                Redo2,
                () => currentCanvas.undo(1),
                '⌘⇧Z',
                t('canvas2'),
                ! currentCanvas.h.value.future.length,
            );
            add(t('fitAll'), Maximize2, currentCanvas.fit, '1', t('canvas2'));

            if (currentPage.nodes.some((item) => item.source && ! item.parent)) {
                const backdrop = currentCanvas.transparentBackdrop;
                add(
                    backdrop.value
                        ? t('useAutomaticPreviewBackdrop')
                        : t('useTransparentPreviewBackdrop'),
                    PaintBucket,
                    () => {
                        backdrop.value = ! backdrop.value;
                    },
                    undefined,
                    t('canvas2'),
                );
            }
        }

        if (! menu.value?.palette) {
            add(t('searchCommands'), Search, palette, '⌘K', t('tools'));

            return list;
        }

        if (focus) {
            add(
                focus.parent ? t('commandReturnToComponent') : t('commandReturnToPage'),
                CornerUpLeft,
                currentCanvas.backFocus,
                'Esc',
                t('canvas2'),
            );
        }

        if (! focus?.saved) {
            for (const [kind, label, icon, key] of [
                ['frame', t('commandFrame'), Scan, 'F'],
                ['rect', t('commandRectangle'), Square, 'R'],
                ['circle', t('commandEllipse'), Circle, 'O'],
                ['text', t('commandText'), Type, 'T'],
                ['image', t('image'), Image, 'I'],
            ] as const) {
                add(
                    t('drawShape', { label }),
                    icon,
                    () => currentCanvas.tool(kind),
                    key,
                    t('tools'),
                );
            }
        }

        add(t('toggleAppearance'), Sun, hooks.toggleTheme, undefined, t('commandView'));
        add(t('showLayers'), Layers, () => hooks.tab('Design'), undefined, t('commandView'));

        if (! focus) {
            add(
                t('projectLibrary'),
                FolderOpen,
                () => (currentCanvas.library.value = true),
                undefined,
                t('project'),
            );
            add(t('components'), Diamond, () => hooks.tab('Components'), undefined, t('project'));
            add(t('themeTokens'), Palette, () => hooks.tab('Theme'), undefined, t('project'));

            if (currentPage.nodes.length) {
                add(t('reviewOrExportCode'), Code2, hooks.vue, undefined, t('project'));
            }

            const seen = new Set<string>();

            function file(source: Instance, isPage: boolean): void {
                if (seen.has(keyFor(source))) {
                    return;
                }

                seen.add(keyFor(source));
                list.push({
                    label: source.path.split('/').at(-1)!,
                    detail: source.path,
                    icon: isPage ? File : Diamond,
                    group: isPage ? t('commandPages') : t('components'),
                    run: () => void insert(source, isPage),
                });
            }

            const catalog = localCatalog.value;

            if (catalog) {
                for (const entry of catalog.entries) {
                    if (entry.type === 'page' || entry.type === 'component') {
                        file(
                            {
                                vite: catalog.id,
                                path: entry.path,
                                exportName: entry.exportName,
                                stylesheet: catalog.css,
                                values: {},
                            },
                            entry.type === 'page',
                        );
                    }
                }
            }

            for (const preview of previews.values()) {
                file(preview.source, preview.isPage);
            }

            function token(label: string, color: string, project = false): number {
                return list.push({
                    label,
                    color,
                    group: t('commandTokens'),
                    icon: Palette,
                    detail: (project ? t('project') : t('canvas2')) + ' · ' + color,
                    run: () => hooks.tab('Theme', project ? label : label.slice(2)),
                });
            }

            for (const [currentKey, currentValue] of Object.entries(currentPage.tokens)) {
                token('--' + currentKey, currentValue);
            }

            const added = new Set<string>();

            for (const item of currentPage.nodes) {
                if (! item.source?.vite) {
                    continue;
                }

                const project = item.source.vite;

                for (const [k, v] of Object.entries({
                    ...previewFor(item.source)?.colors,
                    ...currentPage.viteTokens?.[project],
                })) {
                    if (v.startsWith('#') && ! added.has(project + k)) {
                        token(k, v, true);
                    }

                    added.add(project + k);
                }
            }
        }

        return list;
    });

    function inField(target: EventTarget | null): boolean {
        return (
            target instanceof Element &&
            !! target.closest('dialog,input,textarea,select,[contenteditable=true]')
        );
    }

    function keydown(event: KeyboardEvent): void {
        const command = event.metaKey || event.ctrlKey;
        const shifted =
            ! command &&
            ! event.altKey &&
            event.shiftKey &&
            (event.code === 'KeyF' || event.code === 'KeyA');

        if (
            menu.value ||
            blocked() ||
            (! command && ! shifted) ||
            (event.code === 'KeyK' && ! event.altKey
                ? event.target instanceof Element && event.target.closest('dialog')
                : inField(event.target))
        ) {
            return;
        }

        const key =
            (command ? '⌘' : '') +
            (event.altKey ? '⌥' : '') +
            (event.shiftKey ? '⇧' : '') +
            (event.code.startsWith('Key') ? event.code.slice(3) : event.key.toUpperCase());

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
        ) {
            return;
        }

        // The paste event has the images of the clipboard. A held key pastes only once.
        if (key === '⌘V' && hooks.images.available) {
            if (event.repeat) {
                event.preventDefault();
            }

            return;
        }

        const action = actions.value.find((action) =>
            key === '⌘⌥G'
                ? action.key === '⇧F' && ! currentCanvas.childId.value
                : action.key === key,
        );

        if (! action) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (! action.disabled && ! event.repeat) {
            action.run();
        }
    }

    function pasteEvent(event: ClipboardEvent): void {
        if (menu.value || blocked() || inField(event.target)) {
            return;
        }

        event.preventDefault();

        if (! hooks.images.paste(event)) {
            const action = actions.value.find((action) => action.key === '⌘V');

            if (action && ! action.disabled) {
                action.run();
            }
        }
    }

    onMounted(() => {
        window.addEventListener('keydown', keydown, true);
        window.addEventListener('paste', pasteEvent);
    });
    onUnmounted(() => {
        disposed = true;
        window.removeEventListener('keydown', keydown, true);
        window.removeEventListener('paste', pasteEvent);
    });

    return { menu, actions, palette, context, loading, wrap: () => wrap('flex') };
}
