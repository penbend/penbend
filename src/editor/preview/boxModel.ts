import { toRaw } from 'vue';

import type { ChildView } from './session';

interface Declaration {
    selector: string;
    property: string;
    value: string;
    fromParent: boolean;
}

export interface BoxModel {
    tag: string;
    margin: number[];
    padding: number[];
    border: number[];
    width: number;
    height: number;
    gap: string;
    minHeight: string;
    parentGap: string;
    rules: Declaration[];
}

// Each measurement belongs to a specific frame, even when two previews share
// a source and site ID. Only the current selection requests CSS rules.
export const inspectionFrames = new WeakMap<ChildView, HTMLIFrameElement>();

function edges(value: unknown): boolean {
    return Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);
}

function shortText(value: unknown): boolean {
    return typeof value === 'string' && value.length <= 100;
}

function readBox(value: BoxModel | undefined): BoxModel | undefined {
    if (
        ! value ||
        ! [value.margin, value.padding, value.border].every(edges) ||
        ! [value.width, value.height].every(Number.isFinite) ||
        ! [value.tag, value.gap, value.parentGap, value.minHeight].every(shortText) ||
        ! Array.isArray(value.rules)
    ) {
        return;
    }

    const rules = value.rules
        .slice(0, 60)
        .filter(
            (rule) =>
                rule &&
                typeof rule.selector === 'string' &&
                rule.selector.length <= 512 &&
                shortText(rule.property) &&
                shortText(rule.value) &&
                typeof rule.fromParent === 'boolean',
        );

    return { ...value, rules };
}

export function inspectBox(target: ChildView, update: (box?: BoxModel) => void): () => void {
    const preview = inspectionFrames.get(toRaw(target))?.contentWindow;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => {
        port1.close();
        update(readBox(event.data));
    };

    preview?.postMessage({ action: 'inspect-box', id: target.id }, '*', [port2]);

    return () => port1.close();
}
