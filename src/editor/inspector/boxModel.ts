import { shallowRef, type ShallowRef, toRaw, watch } from 'vue';

import { type ElementStyle, styleKeys } from '../../core/elementStyle';
import { editInstance, templateId } from '../../core/instanceChanges';
import { type CodeStyle, withoutCode } from './styleEdits';

import type { Instance, PropValue } from '../../core/model';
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
    // What the code alone gives each style.
    code?: Record<string, CodeStyle>;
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

// The canvas shares the inspector's latest read for this rendered layer.
const measurements = new WeakMap<ChildView, BoxModel>();

export function boxFor(target: ChildView): BoxModel | undefined {
    return measurements.get(toRaw(target));
}

// What the page cannot know about a layer when it calculates the styles of the code.
interface Edits {
    classes: { key: string; property: string; current: string; original: string }[];
    // The style that the code writes on the tag.
    authored?: string;
}

// The design around a measured layer.
interface Design {
    source: Instance;
    authored?: string;
    tokens?: Record<string, string>;
    // The page shows a value that the design does not have, so it cannot tell what the code gives.
    isTrying?: boolean;
}

function editsOf({ id, element }: ChildView, { source, authored }: Design): Edits {
    const values = source.nested?.[templateId(id)] ?? {};
    const classes = (element?.utilities ?? [])
        .filter((field) => field.key in values && ! field.state && field.matches !== false)
        .map(({ key, property, current }) => ({
            key,
            property,
            current: String(values[key]),
            original: current,
        }));

    return { classes, authored };
}

// Save the styles of a layer. A style that is the same in the code again is not an edit.
export function editStyles(
    source: Instance,
    view: ChildView,
    changes: Record<string, PropValue | undefined>,
): Instance {
    const { utilities, spacing, style } = view.element ?? {};
    const kept = withoutCode(changes, boxFor(view)?.code, {
        values: source.nested?.[templateId(view.id)] ?? {},
        utilities,
        spacing,
        styleValues: style,
    });

    return editInstance(source, view.id, kept);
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

    const code = Object.fromEntries(
        Object.entries(value.code ?? {}).filter(
            ([, entry]) =>
                typeof entry?.value === 'string' &&
                entry.value.length <= 1000 &&
                (entry.source === undefined || typeof entry.source === 'string'),
        ),
    );

    return {
        ...value,
        code,
        specified,
        rules,
        overriddenClasses,
        stylesheetProperties,
        importantProperties,
    };
}

function inspectBox(
    target: ChildView,
    edits: Edits | undefined,
    update: (box?: BoxModel) => void,
): () => void {
    const preview = inspectionFrames.get(toRaw(target))?.contentWindow;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => {
        port1.close();
        update(readBox(event.data));
    };

    preview?.postMessage({ action: 'inspect-box', id: target.id, edits }, '*', [port2]);

    return () => port1.close();
}

export function useBoxModel(
    target: () => ChildView | undefined,
    design: () => Design,
): ShallowRef<BoxModel | undefined> {
    const box = shallowRef<BoxModel>();
    // The code gives the same values during a drag, so the page calculates them once for each edit.
    let known: unknown[] = [];

    watch(
        target,
        (current, previous, onCleanup) => {
            if (current?.id !== previous?.id) {
                box.value = undefined;
            }

            if (! current) {
                return;
            }

            const code = box.value?.code;

            // An edit can come before the answer of the page.
            if (box.value) {
                measurements.set(toRaw(current), box.value);
            }

            const { source, authored, tokens, isTrying } = design();
            const frame = inspectionFrames.get(toRaw(current));
            const state = [current.id, source, tokens, frame, frame?.clientWidth];
            const isKnown = !! code && state.every((item, index) => item === known[index]);
            const edits = isKnown || isTrying ? undefined : editsOf(current, { source, authored });

            onCleanup(
                inspectBox(current, edits, (measurement) => {
                    if (measurement) {
                        known = edits ? state : known;
                        box.value = edits ? measurement : { ...measurement, code };
                        measurements.set(toRaw(current), box.value);
                    } else {
                        box.value = undefined;
                    }
                }),
            );
        },
        { immediate: true },
    );

    return box;
}
