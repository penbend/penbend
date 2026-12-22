import { shallowRef, type ShallowRef, toRaw, watch } from 'vue';

import { type ElementStyle, styleKeys } from '../../core/elementStyle';

import type { OverriddenClass } from '../../core/utilities';
import type { ChildView } from '../preview/session';

export interface Declaration {
    origin?: string;
    spacing?: boolean;
    count?: number;
    overridden?: boolean;
    selector: string;
    property: string;
    value: string;
    fromParent: boolean;
}

export interface BoxModel {
    specified?: ElementStyle;
    tag: string;
    viewport?: number;
    margin: number[];
    padding: number[];
    border: number[];
    width: number;
    height: number;
    gap: string;
    minHeight: string;
    parentGap: string;
    rules: Declaration[];
    overridden?: Declaration[];
    overriddenClasses: OverriddenClass[];
    stylesheetProperties: string[];
    importantProperties?: string[];
}

// Each measurement belongs to a specific frame, even when two previews share
// a source and site ID. Only the current selection requests CSS rules.
export const inspectionFrames = new WeakMap<ChildView, HTMLIFrameElement>();

// The drag handles share the inspector's latest read for this rendered layer.
const measuredProperties = new WeakMap<ChildView, string[]>();

export function stylesheetPropertiesFor(target: ChildView): string[] | undefined {
    return measuredProperties.get(toRaw(target));
}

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

    const overridden = Array.isArray(value.overridden)
        ? value.overridden.slice(0, 30).map((rule) => ({ ...rule, overridden: true }))
        : [];
    const rules = [...value.rules.slice(0, 60), ...overridden].filter(
        (rule) =>
            rule &&
            typeof rule.selector === 'string' &&
            rule.selector.length <= 512 &&
            (! rule.origin || shortText(rule.origin)) &&
            (rule.count === undefined || Number.isSafeInteger(rule.count)) &&
            shortText(rule.property) &&
            shortText(rule.value) &&
            typeof rule.fromParent === 'boolean',
    );

    const overriddenClasses = Array.isArray(value.overriddenClasses)
        ? value.overriddenClasses
              .slice(0, 100)
              .filter((entry) => shortText(entry?.name) && shortText(entry?.property))
        : [];

    const stylesheetProperties = Array.isArray(value.stylesheetProperties)
        ? value.stylesheetProperties.slice(0, 4).filter(shortText)
        : [];

    const importantProperties = Array.isArray(value.importantProperties)
        ? value.importantProperties.slice(0, 60).filter(shortText)
        : [];

    const specified = Object.fromEntries(
        styleKeys.flatMap((key) => {
            const raw = value.specified?.[key];

            return raw && shortText(raw) ? [[key, raw]] : [];
        }),
    );

    return {
        ...value,
        specified,
        rules,
        overriddenClasses,
        stylesheetProperties,
        importantProperties,
    };
}

function inspectBox(target: ChildView, update: (box?: BoxModel) => void): () => void {
    const preview = inspectionFrames.get(toRaw(target))?.contentWindow;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => {
        port1.close();
        update(readBox(event.data));
    };

    preview?.postMessage({ action: 'inspect-box', id: target.id }, '*', [port2]);

    return () => port1.close();
}

export function useBoxModel(target: () => ChildView | undefined): ShallowRef<BoxModel | undefined> {
    const box = shallowRef<BoxModel>();

    watch(
        target,
        (current, previous, onCleanup) => {
            if (current?.id !== previous?.id) {
                box.value = undefined;
            }

            if (current) {
                onCleanup(
                    inspectBox(current, (measurement) => {
                        if (measurement) {
                            measuredProperties.set(
                                toRaw(current),
                                measurement.stylesheetProperties,
                            );
                        }

                        box.value = measurement;
                    }),
                );
            }
        },
        { immediate: true },
    );

    return box;
}
