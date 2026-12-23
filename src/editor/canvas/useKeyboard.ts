import { onMounted, onUnmounted } from 'vue';

import { blockedLayer, children, type Kind, node } from '../../core/model';
import { childViews } from '../preview/session';

import type { CanvasSelection, CanvasSession, CanvasTools } from './session';
import type { CanvasCapture } from './useCapture';
import type { CanvasEdits } from './useEdits';
import type { CanvasHover } from './useHover';

interface KeyboardActions {
    duplicateChild: () => void;
    removeChild: () => void;
    undo: (step: -1 | 1) => void;
    fit: () => void;
    exitFocus: () => void;
    clearToast: () => void;
}

export function useKeyboard(
    { page, focus }: CanvasSession,
    { selected, childId, pick, layer, nudge }: CanvasSelection,
    { editing, hand, space, modal, library, tool }: CanvasTools,
    { duplicate, order, remove, textEdit }: CanvasEdits,
    { point, currentPath, altKey, deepKey }: CanvasHover,
    { interacting, cancelDrag, refresh }: CanvasCapture,
    { duplicateChild, removeChild, undo, fit, exitFocus, clearToast }: KeyboardActions,
): void {
    function selectSibling(event: KeyboardEvent): boolean {
        if (
            layer.value &&
            ! editing.value &&
            ! event.altKey &&
            ! event.metaKey &&
            ! event.ctrlKey &&
            (event.target === document.body ||
                (event.target as Element).closest('.free-canvas, .tree-line')) &&
            ! (event.target as Element).closest(
                '[contenteditable], [role=dialog], button:focus-visible',
            )
        ) {
            const item = layer.value;
            const views = childViews.get(item.id) ?? [];
            const child = views.find((view) => view.id === childId.value);
            const ids = child
                ? views.filter((view) => view.parentId === child.parentId).map((view) => view.id)
                : children(page.value, item.parent)
                      .filter(
                          (sibling) =>
                              ! blockedLayer(page.value, sibling.id) &&
                              sibling.slotName === item.slotName,
                      )
                      .map((sibling) => sibling.id);
            const index = ids.indexOf(child?.id ?? item.id);

            if (index !== -1 && ids.length > 1) {
                event.preventDefault();
                const next = ids[(index + (event.shiftKey ? -1 : 1) + ids.length) % ids.length];

                if (child) {
                    pick(item.id, next);
                } else {
                    pick(next);
                }

                return true;
            }
        }

        return false;
    }

    function enterSelection(event: KeyboardEvent): boolean {
        if (layer.value && ! event.metaKey && ! event.ctrlKey) {
            const first = childViews
                .get(selected.value)
                ?.find((view) => (view.parentId ?? '') === childId.value);
            const nested = children(page.value, selected.value).find(
                (item) => ! item.hidden && ! item.locked,
            );

            if (first || nested || layer.value.kind === 'text') {
                event.preventDefault();

                if (first) {
                    pick(selected.value, first.id);
                } else if (nested) {
                    pick(nested.id);
                } else {
                    textEdit(selected.value);
                }

                return true;
            }
        }

        return false;
    }

    function handleToolKey(event: KeyboardEvent, key: string): void {
        if (key === ' ') {
            event.preventDefault();
            space.value = true;
        }

        if (key === '1') {
            fit();
        }

        if (key === 'h') {
            tool();
            hand.value = true;
        }

        if (key === 'v') {
            tool();
        }

        if (key === 'delete' || key === 'backspace') {
            event.preventDefault();
            remove();
        }

        const tools: Record<string, Kind> = {
            r: 'rect',
            f: 'frame',
            o: 'circle',
            t: 'text',
            i: 'image',
        };

        if (tools[key] && ! (key === 'f' && event.shiftKey)) {
            tool(tools[key]);
        }

        if (key.startsWith('arrow') && layer.value) {
            event.preventDefault();
            const axis = ['arrowleft', 'arrowright'].includes(key) ? 'x' : 'y';
            const sign = ['arrowleft', 'arrowup'].includes(key) ? -1 : 1;

            if (layer.value.parent && node(page.value, layer.value.parent)?.layout !== 'free') {
                order(sign);
            } else {
                nudge(axis, sign * (event.shiftKey ? 10 : 1));
            }
        }
    }

    function keydown(event: KeyboardEvent): void {
        // Customizable native pickers send key events from the focused option.
        if (
            event.target instanceof HTMLSelectElement ||
            event.target instanceof HTMLOptionElement
        ) {
            return;
        }

        if (document.querySelector('[data-keyboard-scope]:popover-open')) {
            return;
        }

        const key = event.key.toLowerCase();
        altKey.value = event.altKey;
        deepKey.value = event.metaKey || event.ctrlKey;

        if (interacting()) {
            if (key === 'escape') {
                cancelDrag();
            } else if (! event.repeat) {
                refresh(event);
            }

            return;
        }

        if (library.value) {
            if (key === 'escape') {
                library.value = false;
            }

            return;
        }

        if (modal.value) {
            if (key === 'escape' && modal.value === 'export') {
                modal.value = false;
            }

            return;
        }

        if (
            key === 'escape' &&
            focus.value &&
            ! editing.value &&
            ! (event.target as Element).matches('input:not([type=range],[type=checkbox]),textarea')
        ) {
            event.preventDefault();
            exitFocus();

            return;
        }

        if ((event.target as Element).matches('input,textarea')) {
            return;
        }

        if (
            (event.target as Element).closest('button:focus-visible, .viewport-bar') &&
            (key === ' ' || key === 'enter')
        ) {
            return;
        }

        if (key === 'escape') {
            tool();
            const parent = currentPath.value.at(-2);
            pick(parent?.layer ?? '', parent?.child);

            return;
        }

        if (key === 'tab' && selectSibling(event)) {
            return;
        }

        if (key === 'enter' && enterSelection(event)) {
            return;
        }

        if (childId.value) {
            if ((event.metaKey || event.ctrlKey) && key === 'd') {
                event.preventDefault();
                duplicateChild();

                return;
            }

            if (key === 'delete' || key === 'backspace') {
                event.preventDefault();

                // Removing a layer selects its parent. A held key must not remove that too.
                if (! event.repeat) {
                    removeChild();
                }

                return;
            }

            if (key.startsWith('arrow')) {
                event.preventDefault();

                return;
            }
        }

        if (event.ctrlKey || event.metaKey) {
            if (key === 'd') {
                event.preventDefault();
                duplicate();
            }

            if (key === 'z') {
                event.preventDefault();
                undo(event.shiftKey ? 1 : -1);
            }

            return;
        }

        handleToolKey(event, key);
    }

    function release(event: Event): void {
        if (event.type === 'blur') {
            cancelDrag();
            point();
            deepKey.value = false;
            altKey.value = false;
        } else if (event instanceof KeyboardEvent) {
            refresh(event);
            deepKey.value = event.metaKey || event.ctrlKey;
            altKey.value = event.altKey;
        }

        if (event.type === 'blur' || (event as KeyboardEvent).key === ' ') {
            space.value = false;
        }
    }

    onMounted(() => {
        fit();
        window.addEventListener('resize', fit);
        window.addEventListener('keydown', keydown);
        window.addEventListener('keyup', release);
        window.addEventListener('blur', release);
    });
    onUnmounted(() => {
        cancelDrag();
        clearToast();
        window.removeEventListener('resize', fit);
        window.removeEventListener('keydown', keydown);
        window.removeEventListener('keyup', release);
        window.removeEventListener('blur', release);
    });
}
