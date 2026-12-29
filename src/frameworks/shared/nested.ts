import { type StaticStyle } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { accepts, type PropSchema } from '../../core/propShape.ts';
import { type ClassEdit, classEdits, type ClassList, splitEdits } from '../../core/utilities.ts';
import { type JSXSite, reactEdits } from '../react/patch.ts';
import { vueEdits } from '../vue/patch.ts';
import { literalEdits, type LiteralRange } from './literal.ts';
import {
    applyEdits,
    type FileEdit,
    placeAddress,
    placeFor,
    type SiteText,
    validText,
    writeClasses,
    writeText,
} from './texts.ts';

import type { ClassTable } from '../../core/classFields.ts';
import type { PropValue } from '../../core/model';

export type NestedValues = Record<string, Record<string, PropValue>>;

interface Range {
    start: number;
    end: number;
}

export interface Site {
    schema?: PropSchema;
    repeated?: boolean;
    // Some props come from an object in the code, so their names are not known.
    spread?: boolean;
    // Every visible text that belongs to this layer, in source order.
    texts?: SiteText[];
    jsx?: JSXSite;
    importName?: string;
    selectionParent?: string;
    slot?: string;
    emptySlots?: string[];
    slotTemplates?: Record<string, number | null>;
    tree?: {
        parent: number;
        index: number;
        end: number;
        close?: number;
        childCount?: number;
        duplicateBlocked?: boolean;
    };
    // The positions for a new layer: next to this one, or at the end of its contents. The parent
    // and the index give the neighbors on the page.
    place?: {
        parent: number;
        index: number;
        before?: boolean;
        after?: boolean;
        close?: number;
    };
    element?: {
        forwarded?: 'leaf' | 'container';
        // Where a component without a file in the project comes from.
        origin?: string;
        depth: number;
        style?: StaticStyle;
        classes?: ClassList;
        // The place of a fixed `src` of an image, and its address.
        image?: Range & { address: string };
        // The place of the text of an image for a person who cannot see it. An image without this
        // text gets it here. The code can also choose the text. Then there is no place.
        alt?: Range & { value?: string };
    };
    componentPath?: string;
    // The component of the file that holds this layer, if it is not the main one.
    part?: string;
    componentEnd?: number;
    props?: Record<string, 'string' | 'number' | 'boolean'>;
    id: string;
    name: string;
    line: number;
    start: number;
    end: number;
    insert: number;
    attrs: {
        key: string;
        raw: string;
        locked: boolean;
        literal?: PropValue;
        ranges?: LiteralRange[];
        start: number;
        end: number;
    }[];
}

// What the user of a component can give it.
export interface ComponentInputs {
    schema?: PropSchema;
    slots?: Record<string, string>;
    // The component shows what its caller puts in it, and has nothing of its own in that place.
    needsText?: boolean;
}

export interface EntrySource extends ComponentInputs {
    // The other components of a React file, by the name of their export.
    components?: Record<string, ComponentInputs>;
    // The classes that each element can get. Only a project with Tailwind has them.
    utilities?: ClassTable;
    framework?: 'react' | 'vue';
    // Other project files that hold a text or the classes of this component.
    files?: Record<string, string>;
    source: string;
    sites: Site[];
    elements: Site[];
}

export function componentIn(entry: EntrySource, exportName?: string): ComponentInputs {
    return entry.components?.[exportName ?? ''] ?? entry;
}

// Only the layers of this component of the file.
export function isIn(entry: EntrySource, exportName: string | undefined, { part }: Site): boolean {
    return part === (entry.components?.[exportName ?? ''] ? exportName : undefined);
}

export function targets(entry: EntrySource): Site[] {
    return [...entry.sites, ...entry.elements].sort((first, second) => first.start - second.start);
}

export interface SourceChange {
    id: string;
    path?: string;
    line: number;
    before: string;
    after: string;
}

function altEdit(site: Site, value: PropValue): FileEdit {
    const place = site.element?.alt;

    if (! place || typeof value !== 'string' || value.length > 2000 || /[\0\n\r]/.test(value)) {
        throw new Error('Unsupported image text.');
    }

    const { start, end } = place;

    return { start, end, text: (start === end ? ' ' : '') + 'alt="' + encode(value) + '"' };
}

// Show the complete line of a text that is not in the markup of its layer.
function lineChange(source: string, edit: FileEdit, id: string): SourceChange {
    const start = source.lastIndexOf('\n', edit.start - 1) + 1;
    const next = source.indexOf('\n', edit.end);
    const before = source.slice(start, next < 0 ? undefined : next);

    return {
        id,
        path: edit.path,
        line: source.slice(0, start).split('\n').length,
        before,
        after: applyEdits(before, [{ ...edit, start: edit.start - start, end: edit.end - start }]),
    };
}

export interface EntryPatch {
    changes: SourceChange[];
    code: string;
    // Edits in other files, for example a translation.
    files: FileEdit[];
}

// Two layers with the same classes in the code cannot each change one of them.
function uniqueEdits(edits: ClassEdit[]): ClassEdit[] {
    const unique = new Map<string, ClassEdit>();

    for (const edit of edits) {
        const key = edit.from || '+' + edit.property + edit.to.split(':').slice(0, -1).join(':');
        const previous = unique.get(key);

        if (previous && previous.to !== edit.to) {
            throw new Error('Two layers use the class “' + edit.from + '”. Change it once.');
        }

        unique.set(key, edit);
    }

    return [...unique.values()];
}

export function patchEntry(entry: EntrySource, values: NestedValues): EntryPatch {
    const { source } = entry;
    const sites = targets(entry);
    const changes: SourceChange[] = [];
    const replacements: FileEdit[] = [];
    // Layers can share one text, so keep one edit for each place.
    const shared = new Map<string, FileEdit>();
    const sharedClasses = new Map<string, { id: string; edits: ClassEdit[] }>();

    for (const id of Object.keys(values)) {
        if (! sites.some((site) => site.id === id)) {
            throw new Error(
                'The component source changed. Reset nested edits or reconnect the original file.',
            );
        }
    }

    for (const site of [...sites].reverse()) {
        if (! values[site.id]) {
            continue;
        }

        if (site.element && ! Object.keys(values[site.id]).length) {
            throw new Error('Choose a style or text to change.');
        }

        const edits: FileEdit[] = [];
        let end = site.jsx?.openingEnd ?? source.indexOf('>', site.insert) + 1;
        const changesForSite = { ...values[site.id] };

        for (const [key, value] of Object.entries(changesForSite)) {
            if (! key.startsWith('$')) {
                continue;
            }

            const place = placeFor(site, key);

            if (! place || ! validText(value)) {
                throw new Error('Unsupported text edit.');
            }

            delete changesForSite[key];
            const edit = writeText(place, value);

            if (! place.path && place.start > site.start && place.end < site.end) {
                end = site.end;
                edits.push(edit);
                continue;
            }

            const address = placeAddress(place);
            const previous = shared.get(address);

            if (previous && previous.text !== edit.text) {
                throw new Error('Two layers use the text “' + place.value + '”. Change it once.');
            }

            if (! previous) {
                const file = place.path ? (entry.files?.[place.path] ?? '') : source;
                shared.set(address, edit);
                changes.unshift(lineChange(file, edit, site.id));
            }
        }

        if (! site.element) {
            for (const [key, value] of Object.entries(changesForSite)) {
                if (typeof value !== 'object') {
                    continue;
                }

                const field = site.schema?.[key];
                const attribute = site.attrs.find((item) => item.key === key);

                if (
                    ! field ||
                    ! accepts(field, value) ||
                    attribute?.locked ||
                    (attribute && attribute.literal === undefined)
                ) {
                    throw new Error('Cannot replace a dynamic or unsupported object prop.');
                }

                if (attribute?.ranges && attribute.literal !== undefined) {
                    edits.push(
                        ...literalEdits(
                            source,
                            attribute.ranges,
                            attribute.literal,
                            value,
                            entry.framework === 'react',
                        ),
                    );
                    delete changesForSite[key];

                    continue;
                }

                const raw = attribute?.raw ?? key;
                const json = JSON.stringify(value).replaceAll('<', '\\u003c');
                const text =
                    entry.framework === 'react'
                        ? raw + '={' + json + '}'
                        : ':' + raw + '="' + encode(json) + '"';
                edits.push(
                    attribute
                        ? { ...attribute, text }
                        : { start: site.insert, end: site.insert, text: ' ' + text },
                );
                delete changesForSite[key];
            }
        }

        if (site.element && 'alt' in changesForSite) {
            edits.push(altEdit(site, changesForSite.alt));
            delete changesForSite.alt;
        }

        const { utilities, styles } = splitEdits(changesForSite);

        if (site.element) {
            for (const edit of classEdits(entry, site, utilities)) {
                const address = placeAddress(edit.place);
                const known = sharedClasses.get(address) ?? { id: site.id, edits: [] };
                sharedClasses.set(address, { ...known, edits: [...known.edits, edit] });
            }
        }

        const own = site.element ? styles : changesForSite;

        if (Object.keys(own).length) {
            const write = entry.framework === 'react' ? reactEdits : vueEdits;
            edits.push(...write(site, own));
        }

        const before = source.slice(site.start, end);
        const after = applyEdits(
            before,
            edits.map((edit) => ({
                ...edit,
                start: edit.start - site.start,
                end: edit.end - site.start,
            })),
        );

        if (before !== after) {
            changes.unshift({ id: site.id, line: site.line, before, after });
        }

        replacements.push(...edits);
    }

    // A component label can follow a child with its own edits. Keep every
    // offset relative to the original source until all ranges are collected.
    const written = [...shared.values()];

    for (const { id, edits } of sharedClasses.values()) {
        const { place } = edits[0];
        const file = place.path ? (entry.files?.[place.path] ?? '') : source;
        const attribute = entry.framework === 'react' ? 'className' : 'class';
        const edit = writeClasses(file, place, uniqueEdits(edits), attribute);
        written.push(edit);
        changes.push(lineChange(file, edit, id));
    }

    const code = applyEdits(source, [...replacements, ...written.filter((edit) => ! edit.path)]);

    return { changes, code, files: written.filter((edit) => edit.path) };
}
