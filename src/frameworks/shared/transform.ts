import { encode } from '../../core/encode.ts';
import { validSlotName } from '../../core/model.ts';
import { instrumentReact } from '../react/instrument.ts';
import { extractReact, promoteReactDefaults } from '../react/transform.ts';
import { extractComponent } from '../vue/extract.ts';
import { instrumentEntry } from '../vue/instrument.ts';
import { promoteDefaults } from '../vue/props.ts';
import { type EntrySource, type Site, targets } from './nested.ts';
import { destinations, duplicateId, type Step, tags } from './structure.ts';
import { markupText } from './texts.ts';

import type { PropSchema } from '../../core/propShape.ts';
import type { ComponentImports } from './componentImports.ts';
import type { Instrumented } from './textPlaces.ts';

function plainText(text: string): string {
    if (typeof text !== 'string' || ! text.trim() || text.length > 500 || /[\0\r\n]/.test(text)) {
        throw new Error('Choose a container and enter a single line of text.');
    }

    // Vue decodes entities as literal text after it identifies interpolations.
    return encode(text).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}

// A photo is often wider than its place in the page. Tailwind already limits its width.
function imageTag(attribute: string, react: boolean, tailwind: boolean): string {
    const style = react ? 'style={{ maxWidth: "100%" }} ' : 'style="max-width: 100%" ';

    return '<img ' + attribute + ' alt="" ' + (tailwind ? '' : style) + '/>';
}

function transform(
    entry: EntrySource,
    step: Step,
    addedId: string,
    imports?: ComponentImports,
    generate?: (path: string, code: string) => void,
    tailwind = false,
    schema?: PropSchema,
): { code: string; ids: { name: string; id: string }[] } {
    const { source } = entry;
    const react = entry.framework === 'react';
    const sites = targets(entry);
    const selected = sites.find((site) => site.id === step.id);
    const ids = sites.map(({ name, id }) => ({ name, id }));

    if (step.kind === 'defaults') {
        return {
            code: react
                ? promoteReactDefaults(source, step.changes, schema)
                : promoteDefaults(source, step.changes, schema),
            ids,
        };
    }

    if (step.kind === 'swap') {
        if (! selected?.componentEnd) {
            throw new Error('Choose a project component without slot content.');
        }

        const { start, componentEnd: end } = selected;
        const raw = source.slice(start, end);
        const index = sites.indexOf(selected);
        const name = imports?.names.get(step.path);
        const old = imports?.declarations?.get(selected.name);
        const replacement = name && imports?.declarations?.get(name);

        if (! name || ! replacement || ! old || selected.element) {
            throw new Error('Choose a project component with readable props.');
        }

        if (selected.name === name) {
            throw new Error('Choose a different component.');
        }

        // Preserve the template syntax, including event handlers and shared bindings.
        // Never discard an expression or silently turn a prop into a DOM attribute.
        let tag = raw;
        const kept = new Set<string>();

        for (const currentAttribute of [...selected.attrs].reverse()) {
            const type = Object.hasOwn(old.props, currentAttribute.key)
                ? old.props[currentAttribute.key]
                : undefined;

            if (! type) {
                if (Object.hasOwn(replacement.props, currentAttribute.key)) {
                    throw new Error('Cannot infer the type of ' + currentAttribute.key + '.');
                }

                if (
                    ! /^(?:class(?:Name)?$|style$|id$|key$|aria[A-Z]|data[A-Z])/.test(
                        currentAttribute.key,
                    )
                ) {
                    throw new Error('Cannot safely transfer ' + currentAttribute.key + '.');
                }

                continue;
            }

            if (replacement.props[currentAttribute.key] === type) {
                kept.add(currentAttribute.key);
                continue;
            }

            if (currentAttribute.locked) {
                throw new Error(
                    'The new component cannot accept the bound prop ' + currentAttribute.key + '.',
                );
            }

            tag =
                tag.slice(0, currentAttribute.start - start).trimEnd() +
                tag.slice(currentAttribute.end - start);
        }

        const missing = replacement.required.filter((key) => ! kept.has(key));

        if (missing.length) {
            throw new Error('Missing required props for ' + name + ': ' + missing.join(', '));
        }

        tag = tag.replace(/^<[^\s/>]+/, '<' + name);

        if (! raw.endsWith('/>')) {
            tag = tag.replace(/<\/[^\s>]+\s*>$/, '</' + name + '>');
        }

        ids[index] = { name, id: selected.id };

        return { code: source.slice(0, start) + tag + source.slice(end), ids };
    }

    const picture = step.kind === 'image' ? imports?.images.get(step.image) : undefined;

    if (step.kind === 'image' && ! picture) {
        throw new Error('Choose an image.');
    }

    if (picture && step.kind === 'image' && step.placement === 'replace') {
        const place = selected?.element?.image;

        if (! place) {
            throw new Error('The code of this layer chooses its image.');
        }

        return { code: source.slice(0, place.start) + picture + source.slice(place.end), ids };
    }

    if (! selected) {
        throw new Error('This template layer is missing or controlled by code.');
    }

    const { start, end } = selected;
    const index = sites.indexOf(selected);
    const count = sites.filter((site) => site.start >= start && site.start < end).length;
    const raw = source.slice(start, end);
    const newline = source.includes('\r\n') ? '\r\n' : '\n';

    function lineStart(at: number): number {
        return source.lastIndexOf('\n', at - 1) + 1;
    }

    function indent(at: number): string {
        return source.slice(lineStart(at), at).match(/^\s*/)?.[0] ?? '';
    }

    const unit = source.includes('\n\t') ? '\t' : '    ';

    function append(
        target: Site,
        text: string,
        at = target.tree!.close!,
    ): { insertion: number; content: string } {
        const base = indent(target.start);
        const inside = source.slice(target.start, at).includes('\n');
        const before = source.slice(lineStart(at), at);
        const insertion = inside && ! before.trim() ? lineStart(at) : at;
        const content = insertion !== at ? base + unit + text + newline : text;

        return { insertion, content };
    }

    if (step.kind === 'component' || step.kind === 'image') {
        const name = step.kind === 'image' ? 'img' : imports?.names.get(step.path);

        if (! name) {
            throw new Error('Choose a component from the connected project.');
        }

        const text = step.kind === 'component' && step.text ? plainText(step.text) : '';
        const component = '<' + name + (text ? '>' + text + '</' + name + '>' : ' />');
        const tag = picture ? imageTag(picture, react, tailwind) : component;

        if (step.placement === 'inside') {
            if (typeof step.slotKey === 'string' && step.slotKey.startsWith('$empty-')) {
                const key = step.slotKey.slice(7);
                const slots = selected.slotTemplates;

                if (
                    ! slots ||
                    (react && key !== 'default') ||
                    ! validSlotName(key) ||
                    slots[key] === null
                ) {
                    throw new Error('Choose an empty static slot.');
                }

                const existing = slots[key];
                const selfClosing = raw.endsWith('/>');
                const at = existing ?? (selfClosing ? end - 2 : source.lastIndexOf('</', end - 1));

                if (at < start) {
                    throw new Error('Missing component tag.');
                }

                const content =
                    react || existing != null
                        ? tag
                        : '<template #' + key + '>' + tag + '</template>';
                ids.splice(sites.filter((site) => site.start < at).length, 0, {
                    name,
                    id: addedId,
                });

                if (selfClosing) {
                    const spelling = raw.match(/^<([^\s/>]+)/)![1];

                    return {
                        code:
                            source.slice(0, at).trimEnd() +
                            '>' +
                            content +
                            '</' +
                            spelling +
                            '>' +
                            source.slice(end),
                        ids,
                    };
                }

                return { code: source.slice(0, at) + content + source.slice(at), ids };
            }

            if (step.slotKey !== undefined) {
                const slot = typeof step.slotKey === 'string' && markupText(selected, step.slotKey);

                if (! slot || typeof step.beforeLabel !== 'boolean') {
                    throw new Error('Choose a static slot label.');
                }

                let at = step.beforeLabel ? slot.start : slot.end;

                if (slot.quote) {
                    const open = source.lastIndexOf('{', slot.start);
                    const close = source.indexOf('}', slot.end);

                    if (
                        open < selected.insert ||
                        close < 0 ||
                        close >= end ||
                        source.slice(open + 1, slot.start - 1).trim() ||
                        source.slice(slot.end + 1, close).trim()
                    ) {
                        throw new Error('Choose a simple text child.');
                    }

                    at = step.beforeLabel ? open : close + 1;
                }

                ids.splice(sites.filter((site) => site.start < at).length, 0, {
                    name,
                    id: addedId,
                });

                return { code: source.slice(0, at) + tag + source.slice(at), ids };
            }

            if (selected.place?.close === undefined) {
                throw new Error('Choose a container for the component.');
            }

            const { insertion, content } = append(selected, tag, selected.place.close);
            ids.splice(index + count, 0, { name, id: addedId });

            return { code: source.slice(0, insertion) + content + source.slice(insertion), ids };
        }

        const after = step.placement === 'after';

        if (
            ! (after ? selected.place?.after : step.placement === 'before' && selected.place?.before)
        ) {
            throw new Error('Choose a position within the template.');
        }

        const at = after ? end : start;
        const gap = source.slice(lineStart(start), start).trim() ? '' : newline + indent(start);
        ids.splice(after ? index + count : index, 0, { name, id: addedId });

        return {
            code: source.slice(0, at) + (after ? gap + tag : tag + gap) + source.slice(at),
            ids,
        };
    }

    // Each other step moves or changes a layer, so it needs to know its neighbors.
    const { tree } = selected;

    if (! tree) {
        throw new Error('This template layer is missing or controlled by code.');
    }

    const { up, down, parent, containers } = destinations(entry, selected)!;

    if (step.kind === 'extract') {
        const name = imports?.names.get(step.path);

        if (! parent || ! name || ! generate || ! selected.element) {
            throw new Error('Choose an element inside the page.');
        }

        const { code, tag } = react
            ? extractReact(entry, selected, step.edits, name, step.path)
            : extractComponent(entry, selected, step.edits, name);
        generate(step.path, code);
        ids.splice(index, count, { name, id: addedId });

        return { code: source.slice(0, start) + tag + source.slice(end), ids };
    }

    if (step.kind === 'insert') {
        if (tree.close === undefined || ! tags.includes(step.tag)) {
            throw new Error('Choose a container and enter a single line of text.');
        }

        const text = plainText(step.text);
        const { insertion, content } = append(
            selected,
            '<' + step.tag + '>' + text + '</' + step.tag + '>',
        );
        ids.splice(index + count, 0, { name: step.tag, id: addedId });

        return { code: source.slice(0, insertion) + content + source.slice(insertion), ids };
    }

    if (! parent) {
        throw new Error('The template root must stay in place.');
    }

    if (step.kind === 'duplicate') {
        if (tree.duplicateBlocked) {
            throw new Error('Cannot duplicate a layer with an ID, key, ref or unknown attributes.');
        }

        const gap = source.slice(lineStart(start), start).trim() ? '' : newline + indent(start);

        // Repeatedly wrapping and copying a group can grow a small request exponentially.
        if (
            ids.length + count > 5000 ||
            Buffer.byteLength(source) + Buffer.byteLength(raw + gap) > 2_000_000
        ) {
            throw new Error('The copied template is too large to preview.');
        }

        const copies = ids
            .slice(index, index + count)
            .map(({ name }, index) => ({ name, id: duplicateId(addedId, index) }));
        ids.splice(index + count, 0, ...copies);

        return { code: source.slice(0, end) + gap + raw + source.slice(end), ids };
    }

    if (step.kind === 'wrap') {
        if (step.layout !== undefined && step.layout !== 'flex') {
            throw new Error('Unsupported wrapper layout.');
        }

        let opening;

        if (! step.layout) {
            opening = '<div>';
        } else if (react) {
            if (tailwind) {
                opening = '<div className="flex">';
            } else {
                opening = '<div style={{ display: "flex" }}>';
            }
        } else if (tailwind) {
            opening = '<div class="flex">';
        } else {
            opening = '<div style="display: flex">';
        }

        ids.splice(index, 0, { name: 'div', id: addedId });

        return { code: source.slice(0, start) + opening + raw + '</div>' + source.slice(end), ids };
    }

    if (step.kind === 'up' || step.kind === 'down') {
        const other = step.kind === 'up' ? up : down;

        if (! other?.tree) {
            throw new Error('Cannot move through a conditional or template boundary.');
        }

        const left = step.kind === 'up' ? other : selected;
        const right = step.kind === 'up' ? selected : other;
        const from = left.start;
        const to = right.tree!.end;
        const gap = source.slice(left.tree!.end, right.start);

        if (gap.trim()) {
            throw new Error('Cannot move across template content.');
        }

        const code =
            source.slice(0, from) +
            source.slice(right.start, to) +
            gap +
            source.slice(from, left.tree!.end) +
            source.slice(to);
        const first = sites.indexOf(left);
        const middle = sites.indexOf(right);
        const last = sites.filter((site) => site.start < to).length;
        ids.splice(first, last - first, ...ids.slice(middle, last), ...ids.slice(first, middle));

        return { code, ids };
    }

    const from = lineStart(start);
    const next = source.indexOf('\n', end);
    const wholeLine =
        next !== -1 && ! source.slice(from, start).trim() && ! source.slice(end, next).trim();
    const cutStart = wholeLine ? from : start;
    const cutEnd = wholeLine ? next + 1 : end;
    const moved = ids.splice(index, count);
    let code = source.slice(0, cutStart) + source.slice(cutEnd);

    if (step.kind === 'remove') {
        return { code, ids };
    }

    if (step.kind !== 'nest') {
        throw new Error('Unknown template operation.');
    }

    const destination = containers.find((site) => site.id === step.parent);

    if (! destination || destination === parent) {
        throw new Error('Choose a different parent outside this layer.');
    }

    const { insertion, content } = append(destination, raw);
    const at = insertion > start ? insertion - (cutEnd - cutStart) : insertion;
    const offset = sites.filter(
        (site) => site.start < insertion && (site.start < start || site.start >= end),
    ).length;
    ids.splice(offset, 0, ...moved);
    code = code.slice(0, at) + content + code.slice(at);

    return { code, ids };
}

export function restructure(
    source: string,
    steps: Step[],
    utilities?: Parameters<typeof instrumentEntry>[1],
    imports?: ComponentImports,
    generate?: (path: string, code: string) => void,
    react = false,
    resolved?: ReadonlyMap<string, string>,
    schema?: PropSchema,
): Instrumented {
    if (! Array.isArray(steps) || ! steps.length || steps.length > 60) {
        throw new Error('Review up to 60 template operations at once.');
    }

    const instrument = react ? instrumentReact : instrumentEntry;
    let parsed = instrument(
        source,
        steps[0].kind === 'extract' ? utilities : undefined,
        undefined,
        resolved,
    );

    for (const [index, step] of steps.entries()) {
        const { code, ids } = transform(
            parsed.entry,
            step,
            'n' + index,
            imports,
            generate,
            !! utilities,
            schema,
        );
        const next = imports ? imports.sync(code, ids) : code;
        parsed = instrument(
            next,
            index === steps.length - 1 || steps[index + 1]?.kind === 'extract'
                ? utilities
                : undefined,
            ids,
            resolved,
        );
    }

    return parsed;
}
