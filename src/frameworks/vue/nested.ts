import { type StaticStyle, styleEdit } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { accepts, type PropSchema } from '../../core/propShape.ts';
import { type ClassList, replaceUtilities, splitEdits } from '../../core/utilities.ts';
import { type JSXSite, reactEdits } from '../react/patch.ts';
import { literalEdits, type LiteralRange } from '../shared/literal.ts';

import type { PropValue } from '../../core/model';

export type NestedValues = Record<string, Record<string, PropValue>>;

export type TextSource =
    | { kind: 'literal'; start: number; end: number; value: string; close: number }
    | { kind: 'prop'; key: string };

export interface Site {
    schema?: PropSchema;
    repeated?: boolean;
    itemLabel?: boolean;
    jsx?: JSXSite;
    importName?: string;
    selectionParent?: string;
    slot?: string;
    namedTexts?: Record<string, Extract<TextSource, { kind: 'literal' }>>;
    emptySlots?: string[];
    slotTemplates?: Record<string, number | null>;
    slotText?: Extract<TextSource, { kind: 'literal' }>;
    tree?: {
        parent: number;
        index: number;
        end: number;
        close?: number;
        childCount?: number;
        duplicateBlocked?: boolean;
    };
    element?: {
        forwarded?: boolean;
        depth: number;
        style?: StaticStyle;
        classes?: ClassList;
        text?: TextSource;
    };
    componentPath?: string;
    componentEnd?: number;
    props?: Record<string, 'string' | 'number' | 'boolean'>;
    id: string;
    name: string;
    line: number;
    start: number;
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

export interface EntrySource {
    schema?: PropSchema;
    framework?: 'react' | 'vue';
    slots?: Record<string, string>;
    source: string;
    sites: Site[];
    elements: Site[];
}

export function targets(entry: EntrySource): Site[] {
    return [...entry.sites, ...entry.elements].sort((first, second) => first.start - second.start);
}

export function patchEntry(
    entry: EntrySource,
    values: NestedValues,
): { changes: { id: string; line: number; before: string; after: string }[]; code: string } {
    const { source } = entry;
    const sites = targets(entry);
    const changes: { id: string; line: number; before: string; after: string }[] = [];
    const replacements: { start: number; end: number; text: string }[] = [];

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

        const edits: { start: number; end: number; text: string }[] = [];
        let end = site.jsx?.openingEnd ?? source.indexOf('>', site.insert) + 1;
        const changesForSite = { ...values[site.id] };

        for (const key of Object.keys(changesForSite)) {
            if (key !== '$text' && ! key.startsWith('$slot-')) {
                continue;
            }

            const target =
                key === '$text'
                    ? (site.element?.text ?? site.slotText)
                    : site.namedTexts?.[key.slice(6)];
            const value = changesForSite[key];

            if (
                target?.kind !== 'literal' ||
                typeof value !== 'string' ||
                value.length > 2000 ||
                ! value.trim() ||
                /[\0\n\r]/.test(value)
            ) {
                throw new Error('Unsupported text edit.');
            }

            delete changesForSite[key];
            end = Math.max(end, target.close);
            const text = site.jsx?.textExpression
                ? JSON.stringify(value)
                : encode(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
            edits.push({ start: target.start, end: target.end, text });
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

        if (entry.framework === 'react') {
            edits.push(...reactEdits(site, changesForSite));
        } else if (site.element) {
            const { utilities, styles } = splitEdits(changesForSite);

            if (Object.keys(utilities).length) {
                const list = site.element.classes;
                const text = replaceUtilities(list, utilities);
                edits.push({
                    start: list!.start,
                    end: list!.end,
                    text: list!.missing ? ' class="' + text + '"' : text,
                });
            }

            if (Object.keys(styles).length || ! edits.length) {
                edits.push(styleEdit(site.insert, site.element.style, styles));
            }
        } else {
            for (const [key, value] of Object.entries(changesForSite)) {
                if (! /^[a-zA-Z][\w-]*$/.test(key) || key in Object.prototype) {
                    throw new Error('Invalid property name.');
                }

                const attribute = site.attrs.find(
                    (currentAttribute) => currentAttribute.key === key,
                );

                if (attribute?.locked) {
                    throw new Error('Cannot replace a dynamic binding.');
                }

                const raw = attribute?.raw ?? key;
                const text =
                    typeof value === 'string'
                        ? raw + '="' + encode(value) + '"'
                        : ':' + raw + '="' + String(value) + '"';
                edits.push(
                    attribute
                        ? { ...attribute, text }
                        : { start: site.insert, end: site.insert, text: ' ' + text },
                );
            }
        }

        const before = source.slice(site.start, end);
        let after = before;

        for (const currentEdit of edits.sort((first, second) => second.start - first.start)) {
            after =
                after.slice(0, currentEdit.start - site.start) +
                currentEdit.text +
                after.slice(currentEdit.end - site.start);
        }

        if (before !== after) {
            changes.unshift({ id: site.id, line: site.line, before, after });
        }

        replacements.push(...edits);
    }

    // A component label can follow a child with its own edits. Keep every
    // offset relative to the original source until all ranges are collected.
    let code = source;

    for (const edit of replacements.sort((first, second) => second.start - first.start)) {
        code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
    }

    return { changes, code };
}
