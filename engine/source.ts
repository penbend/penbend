import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { compileTemplate, parse } from '@vue/compiler-sfc';
import postcss from 'postcss';

import { encode, files } from './types.ts';

import type { Field, FileName, Snapshot, Values } from './types.ts';

type Range = { start: number; end: number; key: string; value: string; attribute?: number }
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const props = ['title', 'country', 'photo', 'x', 'y', 'width', 'height', 'radius', 'bookmark'];
export class Conflict extends Error {}

function assertFile(file: string): asserts file is FileName {
    if (! files.some((name) => name === file)) throw Error('Unsupported file');
}

function source(dir: string, file: FileName) {
    assertFile(file);
    const target = resolve(dir, file);
    if (realpathSync(target) !== target || ! lstatSync(target).isFile())
        throw Error('Only regular example files are allowed');
    return readFileSync(target, 'utf8');
}

function vue(text: string) {
    const { descriptor, errors } = parse(text);
    if (errors.length || ! descriptor.template) throw Error('Cannot parse Vue template');
    return descriptor;
}

function attributes(text: string) {
    const ranges: Range[] = [];
    const template = vue(text).template!;
    const root = template.ast!.children.find((n) => n.type === 1);
    if (! root || root.type !== 1) throw Error('Expected page root');
    for (const node of root.children) {
        if (node.type !== 1 || node.tag !== 'PlaceCard') continue;
        const id = node.props.find((p) => p.type === 6 && p.name === 'id');
        if (id?.type !== 6 || ! id.value || ! /^[a-z][a-z0-9-]*$/.test(id.value.content))
            throw Error('Expected a unique card ID');
        for (const attr of node.props) {
            if (
                attr.type !== 6 ||
                ! props.includes(attr.name) ||
                ! attr.value ||
                ! attr.value.loc.source.startsWith('"')
            )
                continue;
            ranges.push({
                key: id.value.content + '.' + attr.name,
                value: attr.value.content,
                attribute: attr.loc.start.offset,
                start: attr.value.loc.start.offset + 1,
                end: attr.value.loc.end.offset - 1,
            });
        }
    }
    return ranges;
}

function styles(file: FileName, text: string) {
    const block = file === 'PlaceCard.vue' ? vue(text).styles[0] : undefined;
    const offset = block?.loc.start.offset ?? 0;
    const ranges: Range[] = [];
    postcss.parse(block?.content ?? text).walkDecls(/^--/, (d) => {
        const names = block
            ? ['--image-radius', '--label-size', '--label-gap']
            : ['--surface', '--ink', '--card-radius'];
        if (! names.includes(d.prop)) return;
        const start = offset + d.source!.start!.offset + d.prop.length + (d.raws.between ?? ':').length;
        if (text.slice(start, start + d.value.length) !== d.value) throw Error('Unsupported CSS value');
        ranges.push({
            start,
            end: start + d.value.length,
            key: (block ? 'card.' : 'theme.') + d.prop,
            value: d.value,
        });
    });
    return ranges;
}
const rangesFor = (file: FileName, text: string) =>
    file === 'Discover.vue' ? attributes(text) : styles(file, text);

export function inspect(dir: string): Snapshot {
    const fields: Record<string, Field> = {};
    const versions = {} as Snapshot['versions'];
    for (const file of files) {
        const text = source(dir, file);
        versions[file] = digest(text);
        for (const { start, end, key, value } of rangesFor(file, text)) {
            if (Object.hasOwn(fields, key)) throw Error('Ambiguous field ' + key);
            const before = text.slice(0, start);
            const lineStart = before.lastIndexOf('\n') + 1;
            fields[key] = {
                file,
                value,
                line: before.split('\n').length,
                source: text.slice(lineStart).split('\n')[0],
                start: start - lineStart,
                end: end - lineStart,
            };
        }
    }
    return { versions, fields };
}

function valid(key: string, v: string) {
    if (typeof v !== 'string') return false;
    switch (key.split('.')[1]) {
        case 'title':
        case 'country':
            return v.length <= 80 && ! Array.from(v).some(c=>c.charCodeAt(0)<32);
        case 'photo':
            return /^(0|4|6|7|9)$/.test(v);
        case 'bookmark':
            return /^(yes|no)$/.test(v);
        case 'x':
        case 'y':
            return /^-?\d{1,4}$/.test(v);
        case 'width':
        case 'height':
            return /^\d{1,4}$/.test(v) && Number(v) >= 90;
        case '--surface':
        case '--ink':
            return /^#[0-9a-f]{6}$/i.test(v);
        case 'radius':
            return v === 'auto' || /^\d{1,3}px$/.test(v);
        case '--image-radius':
            return v === 'var(--card-radius)' || /^\d{1,3}px$/.test(v);
        case '--label-size':
        case '--label-gap':
        case '--card-radius':
            return /^\d{1,3}px$/.test(v);
        default:
            return false;
    }
}

export function patch(dir: string, file: string, version: string, edits: Values) {
    assertFile(file);
    let text = source(dir, file);
    if (digest(text) !== version)
        throw new Conflict('Source changed on disk. Review the current version.');
    const ranges = rangesFor(file, text);
    const editsToApply = Object.entries(edits)
        .map(([key, value]) => {
            const matches = ranges.filter((r) => r.key === key);
            if (matches.length !== 1 || ! valid(key, value)) throw Error('Unsupported edit: ' + key);
            return { ...matches[0], value };
        })
        .sort((a, b) => b.start - a.start);
    if (! editsToApply.length) throw Error('Select at least one change');
    for (const { start, end, value } of editsToApply) {
        text = text.slice(0, start) + encode(value) + text.slice(end);
    }
    if (file.endsWith('.vue')) {
        const template = vue(text).template!;
        if (compileTemplate({ source: template.content, id: 'preview', filename: file }).errors.length)
            throw Error('Template failed validation');
    }
    const next = rangesFor(file, text);
    for (const { key, value } of editsToApply) {
        if (next.find((r) => r.key === key)?.value !== value)
            throw Error('Edit could not be represented safely');
    }
    return text;
}

export function apply(dir: string, file: string, version: string, edits: Values) {
    assertFile(file);
    const next = patch(dir, file, version, edits);
    const temp = join(dir, '.edit-' + randomUUID());
    try {
        writeFileSync(temp, next, { flag: 'wx' });
        if (digest(source(dir, file)) !== version) throw new Conflict('Source changed during review.');
        renameSync(temp, join(dir, file));
    } finally {
        rmSync(temp, { force: true });
    }
}

// Instrument the example only inside the editor build. The source remains a normal Vue page.
export function previewSource(text: string) {
    const descriptor = vue(text);
    const at = descriptor.scriptSetup!.loc.end.offset;
    const edits = attributes(text).map(({ attribute, start, end, key }) => ({
        start: attribute!,
        end: end + 1,
        value: ':' + text.slice(attribute!, start) + 'values[\'' + key + '\']' + '"',
    }));
    for (const node of descriptor.template!.ast!.children) {
        if (node.type !== 1) continue;
        for (const el of node.children) {
            if (el.type !== 1 || el.tag !== 'PlaceCard') continue;
            const start = el.loc.start.offset + '<PlaceCard'.length;
            edits.push({ start, end: start, value: ' :style="shared"' });
        }
    }
    edits.push({
        start: at,
        end: at,
        value: '\ndefineProps<{values:Record<string,string>,shared:Record<string,string>}>()\n',
    });
    for (const e of edits.sort((a, b) => b.start - a.start))
        text = text.slice(0, e.start) + e.value + text.slice(e.end);
    return text;
}
