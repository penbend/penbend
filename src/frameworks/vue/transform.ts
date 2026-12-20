import { encode } from '../../core/encode.ts';
import { validSlotName } from '../../core/model.ts';
import { instrumentReact } from '../react/instrument.ts';
import { extractReact, promoteReactDefaults } from '../react/transform.ts';
import { extractComponent } from './extract.ts';
import { instrumentEntry } from './instrument.ts';
import { type EntrySource, type Site, targets } from './nested.ts';
import { promoteDefaults } from './props.ts';
import { destinations, duplicateId, type Step, tags } from './structure.ts';

import type { ComponentImports } from './componentImports.ts';

function transform(
    entry: EntrySource,
    step: Step,
    addedId: string,
    imports?: ComponentImports,
    generate?: (path: string, code: string) => void,
    tailwind = false,
) {
    const { source } = entry;
    const react = entry.framework === 'react';
    const sites = targets(entry);
    const selected = sites.find((s) => s.id === step.id);
    const ids = sites.map(({ name, id }) => ({ name, id }));
    if (step.kind === 'defaults') return { code: (react ? promoteReactDefaults : promoteDefaults)(source, step.changes), ids };
    if (step.kind === 'swap') {
        if (! selected?.componentEnd) throw Error('Choose a project component without slot content.');
        const { start, componentEnd: end } = selected;
        const raw = source.slice(start, end);
        const index = sites.indexOf(selected);
        const name = imports?.names.get(step.path);
        const old = imports?.declarations?.get(selected.name);
        const replacement = name && imports?.declarations?.get(name);
        if (! name || ! replacement || ! old || selected.element)
            throw Error('Choose a project component with readable props.');
        if (selected.name === name) throw Error('Choose a different component.');
        // Preserve the template syntax, including event handlers and shared bindings.
        // Never discard an expression or silently turn a prop into a DOM attribute.
        let tag = raw;
        const kept = new Set<string>();
        for (const a of [...selected.attrs].reverse()) {
            const type = Object.hasOwn(old.props, a.key) ? old.props[a.key] : undefined;
            if (! type) {
                if (Object.hasOwn(replacement.props, a.key))
                    throw Error('Cannot infer the type of ' + a.key + '.');
                if (! /^(?:class(?:Name)?$|style$|id$|key$|aria[A-Z]|data[A-Z])/.test(a.key))
                    throw Error('Cannot safely transfer ' + a.key + '.');
                continue;
            }
            if (replacement.props[a.key] === type) {
                kept.add(a.key);
                continue;
            }
            if (a.locked) throw Error('The new component cannot accept the bound prop ' + a.key + '.');
            tag = tag.slice(0, a.start - start).trimEnd() + tag.slice(a.end - start);
        }
        const missing = replacement.required.filter((k) => ! kept.has(k));
        if (missing.length) throw Error('Missing required props for ' + name + ': ' + missing.join(', '));
        tag = tag.replace(/^<[^\s/>]+/, '<' + name);
        if (! raw.endsWith('/>')) tag = tag.replace(/<\/[^\s>]+\s*>$/, '</' + name + '>');
        ids[index] = { name, id: selected.id };
        return { code: source.slice(0, start) + tag + source.slice(end), ids };
    }
    if (! selected?.tree) throw Error('This template layer is missing or controlled by code.');
    const { start, tree } = selected;
    const { end } = tree;
    const { up, down, parent, containers } = destinations(entry, selected)!;
    const index = sites.indexOf(selected);
    const count = sites.filter((s) => s.start >= start && s.start < end).length;
    const raw = source.slice(start, end);
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lineStart = (at: number) => source.lastIndexOf('\n', at - 1) + 1;
    const indent = (at: number) => source.slice(lineStart(at), at).match(/^\s*/)?.[0] ?? '';
    const unit = source.includes('\n\t') ? '\t' : '    ';
    function append(target: Site, text: string) {
        const at = target.tree!.close!;
        const base = indent(target.start);
        const inside = source.slice(target.start, at).includes('\n');
        const before = source.slice(lineStart(at), at);
        const insertion = inside && ! before.trim() ? lineStart(at) : at;
        const content = insertion !== at ? base + unit + text + newline : text;
        return { insertion, content };
    }
    if (step.kind === 'extract') {
        const name = imports?.names.get(step.path);
        if (! parent || ! name || ! generate || ! selected.element)
            throw Error('Choose an element inside the page.');
        const { code, tag } = react ? extractReact(entry, selected, step.edits, name, step.path) : extractComponent(entry, selected, step.edits, name);
        generate(step.path, code);
        ids.splice(index, count, { name, id: addedId });
        return { code: source.slice(0, start) + tag + source.slice(end), ids };
    }
    if (step.kind === 'component') {
        const name = imports?.names.get(step.path);
        if (! name) throw Error('Choose a component from the connected project.');
        const tag = '<' + name + ' />';
        if (step.placement === 'inside') {
            if (typeof step.slotKey === 'string' && step.slotKey.startsWith('$empty-')) {
                const key = step.slotKey.slice(7);
                const slots = selected.slotTemplates;
                if (! slots || (react && key !== 'default') || ! validSlotName(key) || slots[key] === null)
                    throw Error('Choose an empty static slot.');
                const existing = slots[key];
                const selfClosing = raw.endsWith('/>');
                const at = existing ?? (selfClosing ? end - 2 : source.lastIndexOf('</', end - 1));
                if (at < start) throw Error('Missing component tag.');
                const content = react || existing != null ? tag : '<template #' + key + '>' + tag + '</template>';
                ids.splice(sites.filter((s) => s.start < at).length, 0, { name, id: addedId });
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
                const slot =
                    step.slotKey === '$text'
                        ? selected.slotText
                        : typeof step.slotKey === 'string' && step.slotKey.startsWith('$slot-')
                          ? selected.namedTexts?.[step.slotKey.slice(6)]
                          : undefined;
                if (slot?.kind !== 'literal' || typeof step.beforeLabel !== 'boolean')
                    throw Error('Choose a static slot label.');
                let at = step.beforeLabel ? slot.start : slot.end;
                if (selected.jsx?.textExpression) {
                    const open = source.lastIndexOf('{', slot.start);
                    const close = source.indexOf('}', slot.end);
                    if (open < selected.insert || close < 0 || close >= end ||
                        source.slice(open + 1, slot.start).trim() || source.slice(slot.end, close).trim())
                        throw Error('Choose a simple text child.');
                    at = step.beforeLabel ? open : close + 1;
                }
                ids.splice(sites.filter((s) => s.start < at).length, 0, { name, id: addedId });
                return { code: source.slice(0, at) + tag + source.slice(at), ids };
            }
            if (tree.close === undefined) throw Error('Choose a container for the component.');
            const { insertion, content } = append(selected, tag);
            ids.splice(index + count, 0, { name, id: addedId });
            return { code: source.slice(0, insertion) + content + source.slice(insertion), ids };
        }
        if (! parent || ! ['before', 'after'].includes(step.placement))
            throw Error('Choose a position within the template.');
        const after = step.placement === 'after';
        const at = after ? end : start;
        const gap = source.slice(lineStart(start), start).trim() ? '' : newline + indent(start);
        ids.splice(after ? index + count : index, 0, { name, id: addedId });
        return { code: source.slice(0, at) + (after ? gap + tag : tag + gap) + source.slice(at), ids };
    }
    if (step.kind === 'insert') {
        if (
            tree.close === undefined ||
            ! tags.includes(step.tag) ||
            typeof step.text !== 'string' ||
            ! step.text.trim() ||
            step.text.length > 500 ||
            /[\0\r\n]/.test(step.text)
        )
            throw Error('Choose a container and enter a single line of text.');
        // Vue decodes entities as literal text after it identifies interpolations.
        const text = encode(step.text).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
        const { insertion, content } = append(
            selected,
            '<' + step.tag + '>' + text + '</' + step.tag + '>',
        );
        ids.splice(index + count, 0, { name: step.tag, id: addedId });
        return { code: source.slice(0, insertion) + content + source.slice(insertion), ids };
    }
    if (! parent) throw Error('The template root must stay in place.');
    if (step.kind === 'duplicate') {
        if (tree.duplicateBlocked)
            throw Error('Cannot duplicate a layer with an ID, key, ref or unknown attributes.');
        const gap = source.slice(lineStart(start), start).trim() ? '' : newline + indent(start);
        // Repeatedly wrapping and copying a group can grow a small request exponentially.
        if (
            ids.length + count > 5000 ||
            Buffer.byteLength(source) + Buffer.byteLength(raw + gap) > 2_000_000
        )
            throw Error('The copied template is too large to preview.');
        const copies = ids
            .slice(index, index + count)
            .map(({ name }, i) => ({ name, id: duplicateId(addedId, i) }));
        ids.splice(index + count, 0, ...copies);
        return { code: source.slice(0, end) + gap + raw + source.slice(end), ids };
    }
    if (step.kind === 'wrap') {
        if (step.layout !== undefined && step.layout !== 'flex')
            throw Error('Unsupported wrapper layout.');
        const opening = ! step.layout
            ? '<div>'
            : react
              ? tailwind ? '<div className="flex">' : '<div style={{ display: "flex" }}>'
              : tailwind
              ? '<div class="flex">'
              : '<div style="display: flex">';
        ids.splice(index, 0, { name: 'div', id: addedId });
        return { code: source.slice(0, start) + opening + raw + '</div>' + source.slice(end), ids };
    }
    if (step.kind === 'up' || step.kind === 'down') {
        const other = step.kind === 'up' ? up : down;
        if (! other?.tree) throw Error('Cannot move through a conditional or template boundary.');
        const left = step.kind === 'up' ? other : selected;
        const right = step.kind === 'up' ? selected : other;
        const from = left.start,
            to = right.tree!.end;
        const gap = source.slice(left.tree!.end, right.start);
        if (gap.trim()) throw Error('Cannot move across template content.');
        const code =
            source.slice(0, from) +
            source.slice(right.start, to) +
            gap +
            source.slice(from, left.tree!.end) +
            source.slice(to);
        const first = sites.indexOf(left),
            middle = sites.indexOf(right);
        const last = sites.filter((s) => s.start < to).length;
        ids.splice(first, last - first, ...ids.slice(middle, last), ...ids.slice(first, middle));
        return { code, ids };
    }
    const from = lineStart(start);
    const next = source.indexOf('\n', end);
    const wholeLine = next !== - 1 && ! source.slice(from, start).trim() && ! source.slice(end, next).trim();
    const cutStart = wholeLine ? from : start,
        cutEnd = wholeLine ? next + 1 : end;
    const moved = ids.splice(index, count);
    let code = source.slice(0, cutStart) + source.slice(cutEnd);
    if (step.kind === 'remove') return { code, ids };
    if (step.kind !== 'nest') throw Error('Unknown template operation.');
    const destination = containers.find((s) => s.id === step.parent);
    if (! destination || destination === parent)
        throw Error('Choose a different parent outside this layer.');
    const { insertion, content } = append(destination, raw);
    const at = insertion > start ? insertion - (cutEnd - cutStart) : insertion;
    const offset = sites.filter((s) => s.start < insertion && (s.start < start || s.start >= end)).length;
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
) {
    if (! Array.isArray(steps) || ! steps.length || steps.length > 60)
        throw Error('Review up to 60 template operations at once.');
    const instrument = react ? instrumentReact : instrumentEntry;
    let parsed = instrument(source, steps[0].kind === 'extract' ? utilities : undefined);
    for (const [i, step] of steps.entries()) {
        const { code, ids } = transform(parsed.entry, step, 'n' + i, imports, generate, !! utilities);
        const next = imports ? imports.sync(code, ids) : code;
        parsed = instrument(
            next,
            i === steps.length - 1 || steps[i + 1]?.kind === 'extract' ? utilities : undefined,
            ids,
        );
    }
    return parsed;
}
