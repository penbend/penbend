import { nextTick } from 'vue';
import { useI18n } from 'vue-i18n';

import { canHug, fitFreeFrame } from '../../core/canvasSizing';
import { insertAtSlot } from '../../core/directLayout';
import {
    children,
    cloneTree,
    type Layer,
    layoutKeys,
    local,
    moveInto,
    node,
    type Page,
    removeTree,
    reorder,
    setSource,
    type Sizing,
} from '../../core/model';
import { componentHeights, inlineWidths } from '../preview/session';
import { setGeometry } from './useSelection';

import type { CanvasSelection, CanvasSession, CanvasTools } from './session';
import type { CanvasMeasurements, CanvasViewport } from './useViewport';

interface RepeatedCopies {
    page: Page;
    from: string[];
    to: string[];
    mode: string;
}

export interface CanvasEdits {
    createToken: (name: string, color: string, style: Partial<Layer>) => void;
    commitText: (
        id: string,
        source: NonNullable<Layer['source']>,
        sizing: Pick<Partial<Layer>, 'widthMode' | 'heightMode'>,
    ) => void;
    patch: (value: Partial<Layer>, tokens?: Record<string, string>) => void;
    previousCopies: (ids: string[]) => string[] | undefined;
    rememberCopies: (from: string[] | undefined, to: string[]) => void;
    duplicate: () => void;
    remove: () => void;
    order: (step: -1 | 1) => void;
    parent: (id: string | null) => void;
    textEdit: (id: string) => void;
    finishText: (value?: string) => void;
    supportsHug: (item: Layer, handle: string) => boolean;
    sizeModes: (axis: 'w' | 'h') => Sizing[];
    cycleSize: (axis: 'w' | 'h') => void;
    hug: (handle: string) => void;
}

export function useEdits(
    { page, stage, basePage, breakpoint, change, live, toast }: CanvasSession,
    { selected, layer, selection, pick, pickMany, free }: CanvasSelection,
    { editing }: CanvasTools,
    { box }: CanvasViewport,
    { measure, positionOf }: CanvasMeasurements,
): CanvasEdits {
    const { t } = useI18n();

    // Save a color as a token of the design. The style already uses the token.
    function createToken(name: string, color: string, style: Partial<Layer>): void {
        if (
            ! /^[a-z][\w-]{0,80}$/i.test(name) ||
            name in page.value.tokens ||
            ! /^#[0-9a-f]{6}$/i.test(color)
        ) {
            return;
        }

        change((draft) => {
            const item = node(draft, selected.value);

            if (! item) {
                return;
            }

            const { fill, ...others } = style;
            draft.tokens[name] = color;
            Object.assign(item, others);

            if (fill) {
                setGeometry(item, breakpoint.value, { fill });
            }
        });
    }

    function commitText(
        id: string,
        source: NonNullable<Layer['source']>,
        sizing: Pick<Partial<Layer>, 'widthMode' | 'heightMode'>,
    ): void {
        // Blur may finish after another layer has been selected or started moving.

        function apply(draft: Page): void {
            const item = node(draft, id);

            if (! item?.source) {
                return;
            }

            Object.assign(item, sizing);
            setSource(draft, item, source);
        }

        change(apply);

        if (live.value) {
            apply(live.value);
        }
    }

    // The changes can use colors that the design does not have yet.
    function patch(value: Partial<Layer>, tokens: Record<string, string> = {}): void {
        change((draft) => {
            const item = node(draft, selected.value);

            if (! item) {
                return;
            }

            Object.assign(draft.tokens, tokens);

            // Follow an inline control's label only when the drop gave it its natural width.
            if (value.source?.slots && ! item.widthMode && item.w === inlineWidths.get(item.id)) {
                item.widthMode = 'hug';
            }

            if (value.layout === 'free' && layer.value?.layout !== 'free') {
                const origin = positionOf(draft, item.id);

                for (const child of children(draft, item.id)) {
                    const childBox = measure(child.id);
                    const position = childBox
                        ? {
                              x: Math.round(childBox.x - origin.x),
                              y: Math.round(childBox.y - origin.y),
                          }
                        : local(draft, child);

                    if (breakpoint.value === 'base') {
                        Object.assign(child, position);
                    } else {
                        Object.assign(
                            ((child.responsive ??= {})[breakpoint.value] ??= {}),
                            position,
                        );
                    }
                }

                if (layer.value?.widthMode === 'hug') {
                    value.widthMode = 'fixed';
                }

                if (layer.value?.heightMode === 'hug') {
                    value.heightMode = 'fixed';
                }
            }

            if (breakpoint.value !== 'base' && ! item.source) {
                const values = { ...value };
                const mode = breakpoint.value;

                for (const key of layoutKeys) {
                    if (key in values && (item.parent || (key !== 'x' && key !== 'y'))) {
                        item.responsive ??= {};
                        item.responsive[mode] ??= {};
                        const styles = item.responsive[mode];
                        Object.assign(styles, { [key]: values[key] });
                        delete values[key];
                    }
                }

                Object.assign(item, values);
            } else {
                Object.assign(item, value);
            }

            if (value.source) {
                setSource(draft, item, value.source);
            }

            if (value.name && item.linked) {
                for (const other of draft.nodes) {
                    if (other.linked === item.linked) {
                        other.name = value.name;
                    }
                }
            }
        });
    }

    // Repeat the final, snapped displacement only on this history entry and selection.
    let repeat: RepeatedCopies | undefined;

    function previousCopies(ids: string[]): string[] | undefined {
        return repeat?.page === basePage.value &&
            repeat.mode === breakpoint.value &&
            repeat.to.length === ids.length &&
            ids.every((id, index) => id === repeat!.to[index])
            ? repeat.from
            : undefined;
    }

    function rememberCopies(from: string[] | undefined, to: string[]): void {
        if (from) {
            repeat = { page: basePage.value, from, to, mode: breakpoint.value };
        }
    }

    function duplicate(): void {
        if (! layer.value) {
            return;
        }

        const ids = selection.value;
        const from = previousCopies(ids);
        const copies: string[] = [];
        change((draft) => {
            ids.forEach((id, index) => {
                const current = node(page.value, id)!;
                const previous = from && node(page.value, from[index]);
                const flow = ! free(current.parent);
                const step =
                    previous && previous.parent === current.parent && ! flow ? previous : undefined;
                const siblings = children(draft, current.parent);
                const next = siblings[siblings.findIndex((item) => item.id === id) + 1];
                const clone = cloneTree(draft, id, 0, 0);

                if (flow) {
                    insertAtSlot(draft, clone.id, next?.id);
                } else {
                    setGeometry(clone, breakpoint.value, {
                        x: current.x + (step ? current.x - step.x : 24),
                        y: current.y + (step ? current.y - step.y : 24),
                    });
                }

                copies.push(clone.id);
            });
            pickMany(copies);
        });
        rememberCopies(ids, copies);
    }

    function remove(): void {
        if (! layer.value) {
            return;
        }

        change((draft) => {
            selection.value.forEach((id) => removeTree(draft, id));
            pick('');
        });
    }

    function order(step: -1 | 1): void {
        change((draft) => reorder(draft, selected.value, step));
    }

    function parent(id: string | null): void {
        change((draft) => moveInto(draft, selected.value, id));
    }

    function textEdit(id: string): void {
        if (node(page.value, id)?.kind !== 'text') {
            return;
        }

        pick(id);
        editing.value = id;
        nextTick(() => {
            const input = stage.value?.querySelector<HTMLElement>('.direct-text');

            if (! input) {
                return;
            }

            input.focus({ preventScroll: true });
            const range = document.createRange();
            range.selectNodeContents(input);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
        });
    }

    function finishText(value?: string): void {
        const id = editing.value;
        editing.value = '';

        if (id && value !== undefined) {
            change((draft) => {
                const target = node(draft, id);

                if (target) {
                    target.text = value;
                }
            });
        }
    }

    function supportsHug(item: Layer, handle: string): boolean {
        return (
            canHug(item) ||
            inlineWidths.has(item.id) ||
            (/[ns]/.test(handle) && componentHeights.has(item.id))
        );
    }

    function sizeModes(axis: 'w' | 'h'): Sizing[] {
        const item = layer.value;
        const options: Sizing[] = ['fixed'];

        if (
            item &&
            supportsHug(item, axis === 'h' ? 's' : 'e') &&
            ! (item.kind === 'frame' && item.layout === 'free')
        ) {
            options.push('hug');
        }

        if (item && ! free(item.parent) && ! item.slotName) {
            options.push('fill');
        }

        return options;
    }

    function cycleSize(axis: 'w' | 'h'): void {
        const item = box.value;

        if (! item) {
            return;
        }

        const key = axis === 'w' ? 'widthMode' : 'heightMode';
        const options = sizeModes(axis);
        const next = options[(options.indexOf(item[key] ?? 'fixed') + 1) % options.length];
        patch({ [key]: next, ...(next === 'fixed' ? { [axis]: Math.round(item[axis]) } : {}) });
    }

    function hug(handle: string): void {
        const item = layer.value;

        if (! item || ! supportsHug(item, handle)) {
            return;
        }

        if (item.kind === 'frame' && item.layout === 'free') {
            const fit = fitFreeFrame(page.value, item, handle, measure);

            if (! fit) {
                return toast(t('emptyFrame'));
            }

            change((draft) => {
                setGeometry(node(draft, item.id)!, breakpoint.value, fit.patch);

                for (const { id, ...offset } of fit.offsets) {
                    if (Object.keys(offset).length) {
                        setGeometry(node(draft, id)!, breakpoint.value, offset);
                    }
                }
            });
        } else {
            patch({
                ...(/[ew]/.test(handle) && supportsHug(item, 'e') ? { widthMode: 'hug' } : {}),
                ...(/[ns]/.test(handle) ? { heightMode: 'hug' } : {}),
            });
        }
    }

    return {
        createToken,
        commitText,
        patch,
        previousCopies,
        rememberCopies,
        duplicate,
        remove,
        order,
        parent,
        textEdit,
        finishText,
        supportsHug,
        sizeModes,
        cycleSize,
        hug,
    };
}
