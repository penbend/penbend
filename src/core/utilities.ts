import type { EntrySource, NestedValues } from '../frameworks/vue/nested.ts';
import type { PropValue } from './model.ts';

export type Utility = {
    breakpoint?: string
    media?: string
    matches?: boolean
    shadowed: boolean
    key: string
    label: string
    current: string
    choices: string[]
    property: string
}
export type ClassList = {
    missing?: boolean
    attrStart: number
    start: number
    end: number
    value: string
    fields: Utility[]
}

export function replaceUtilities(list: ClassList | undefined, values: Record<string, PropValue>) {
    if (! list) throw Error('This element has no editable Tailwind utility.');
    const replacements = new Map<string, string>();
    const additions: string[] = [];
    for (const [key, value] of Object.entries(values)) {
        const field = list.fields.find((f) => f.key === key);
        if (
            ! field ||
            typeof value !== 'string' ||
            (! (field.breakpoint && field.current && value === '') && ! field.choices.includes(value))
        )
            throw Error('Unsupported Tailwind utility. Reset the draft or refresh previews.');
        if (field.current) replacements.set(field.current, value);
        else additions.push(value);
    }
    const updated = list.value.replace(/\S+/g, (part) => replacements.get(part) ?? part);
    return additions.length
        ? updated + (updated && ! /\s$/.test(updated) ? ' ' : '') + additions.join(' ')
        : updated;
}

export function splitEdits(values: Record<string, PropValue>) {
    const utilities: Record<string, PropValue> = {};
    const styles: Record<string, PropValue> = {};
    for (const [key, value] of Object.entries(values)) {
        if (key.startsWith('tw-')) utilities[key] = value;
        else styles[key] = value;
    }
    return { utilities, styles };
}

// Send separate class and style bindings so Vue retains the real cascade and responsive variants.
export function previewEdits(entry: EntrySource | undefined, values: NestedValues) {
    const nested = { ...values };
    const classes: Record<string, string> = {};
    const texts: Record<string, string> = {};
    for (const site of entry?.sites ?? []) {
        const edits = { ...values[site.id] };
        for (const name of Object.keys(site.namedTexts ?? {})) {
            const key = '$slot-' + name;
            const value = edits[key];
            if (typeof value === 'string') {
                texts[site.id + ':' + name] = value;
                delete edits[key];
                nested[site.id] = edits;
            }
        }
        if (! site.slotText || typeof edits?.$text !== 'string') continue;
        const { $text, ...other } = edits;
        texts[site.id] = $text;
        nested[site.id] = other;
    }
    for (const site of entry?.elements ?? []) {
        if (! values[site.id]) continue;
        const { utilities, styles } = splitEdits(values[site.id]);
        if (typeof styles.$text === 'string' && site.element?.text?.kind === 'literal')
            texts[site.id] = styles.$text;
        delete styles.$text;
        nested[site.id] = styles;
        if (Object.keys(utilities).length)
            classes[site.id] = replaceUtilities(site.element?.classes, utilities);
    }
    return { nested, classes, texts };
}

// Tailwind generates min-width media rules in the project's chosen units.
export function minWidth(u: Utility) {
    const m = u.media?.match(/(?:min-width\s*:|width\s*>=)\s*([\d.]+)(rem|em|px)/);
    return ! u.breakpoint ? 0 : m ? Number(m[1]) * (m[2] === 'px' ? 1 : 16) : - 1;
}
export function activeBreakpoint(fields: Utility[]) {
    return (
        fields.filter((u) => u.matches && minWidth(u) > 0).sort((a, b) => minWidth(b) - minWidth(a))[0]
            ?.breakpoint ?? ''
    );
}
export function inheritedUtility(field: Utility, all: Utility[], values: Record<string, PropValue>) {
    return (
        all
            .filter(
                (u) =>
                    u.property === field.property && minWidth(u) >= 0 && minWidth(u) < minWidth(field),
            )
            .sort((a, b) => minWidth(b) - minWidth(a))
            .map((u) => values[u.key] ?? u.current)
            .find(Boolean) || 'Default'
    );
}
