import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';

import { normalizedToken } from '../core/theme.ts';
import { frameFiles } from '../frameworks/shared/creation.ts';
import { patchTheme } from '../frameworks/shared/theme.ts';
import {
    buildPreview,
    checkInputs,
    fileAt,
    hash,
    type Project,
    reviewPreview,
    SourceConflict,
} from '../frameworks/shared/vite.ts';

import type { NestedValues } from '../frameworks/vue/nested.ts';
import type { Structure } from '../frameworks/vue/structure.ts';

export type Proposal = { path: string; version: string; edits: NestedValues; structure?: Structure }
function validPath(path: string, allowCSS = false) {
    if (
        typeof path !== 'string' ||
        ! /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(vue|jsx|tsx|css)$/.test(path) ||
        (! allowCSS && path.endsWith('.css'))
    )
        throw Error('Use simple project-relative component paths for patch export.');
}

// Look ahead for the nearest unchanged line. The bounded window keeps large
// repeated templates cheap. A large rewrite falls back to one replacement.
function changedRanges(a: string[], b: string[]) {
    const ranges: { a: number; b: number; endA: number; endB: number }[] = [];
    let i = 0,
        j = 0,
        endA = a.length,
        endB = b.length;
    while (endA && endB && a[endA - 1] === b[endB - 1]) {
        endA --;
        endB --;
    }
    while (i < endA || j < endB) {
        if (i < endA && j < endB && a[i] === b[j]) {
            i ++;
            j ++;
            continue;
        }
        const range = { a: i, b: j, endA, endB };
        const lookup = new Map<string, number>();
        for (let k = i; k < Math.min(endA, i + 48); k ++) if (! lookup.has(a[k])) lookup.set(a[k], k);
        for (let k = j; k < Math.min(endB, j + 48); k ++) {
            const next = lookup.get(b[k]);
            if (next !== undefined && next + k < range.endA + range.endB) {
                range.endA = next;
                range.endB = k;
            }
        }
        ranges.push(range);
        i = range.endA;
        j = range.endB;
    }
    return ranges;
}

// Preserve each line terminator, split non-adjacent edits and supply the
// three context lines Git expects. Null marks a new file.
export function patchFile(path: string, before: string | null, after: string) {
    validPath(path, true);
    if (before === after) return '';
    const split = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const a = split(before ?? ''),
        b = split(after);
    const changes = changedRanges(a, b);
    const lines = (prefix: string, rows: string[]) =>
        rows
            .map(
                (line) =>
                    prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n'),
            )
            .join('');
    const range = (start: number, end: number) =>
        (end === start ? start : start + 1) + ',' + (end - start);
    let result =
        'diff --git a/' +
        path +
        ' b/' +
        path +
        '\n' +
        (before === null ? 'new file mode 100644\n--- /dev/null' : '--- a/' + path) +
        '\n+++ b/' +
        path +
        '\n';
    for (let i = 0; i < changes.length;) {
        const first = changes[i];
        const startA = Math.max(0, first.a - 3),
            startB = Math.max(0, first.b - 3);
        let last: typeof first,
            at = startA,
            body = '';
        do {
            last = changes[i ++];
            body +=
                lines(' ', a.slice(at, last.a)) +
                lines('-', a.slice(last.a, last.endA)) +
                lines('+', b.slice(last.b, last.endB));
            at = last.endA;
        } while (i < changes.length && changes[i].a - at <= 6);
        const endA = Math.min(a.length, at + 3),
            endB = Math.min(b.length, last.endB + 3);
        result +=
            '@@ -' +
            range(startA, endA) +
            ' +' +
            range(startB, endB) +
            ' @@\n' +
            body +
            lines(' ', a.slice(at, endA));
    }
    return result;
}

export type ThemeProposal = { path: string; version: string; edits: Record<string, string> }
export async function reviewChanges(project: Project, proposals: Proposal[], theme?: ThemeProposal) {
    if (! Array.isArray(proposals) || ! proposals.length || proposals.length > 6)
        throw Error('Select between one and six files.');
    const paths = new Set<string>();
    for (const { path } of proposals) {
        validPath(path);
        if (paths.has(path.toLowerCase())) throw Error('Choose one draft per file.');
        paths.add(path.toLowerCase());
    }
    const virtual = new Map<string, string>();
    const proposed: { path: string; version?: string; before: string | null; code: string }[] = [];
    const additions: typeof proposed = [];
    for (const { path, version, edits, structure } of proposals) {
        const file = await fileAt(project.root, path);
        const before = await readFile(file, 'utf8');
        if (hash(before) !== version)
            throw new SourceConflict(path + ' changed on disk. Refresh and review again.');
        const components = await frameFiles(project, structure, path);
        const single = await reviewPreview(
            project,
            path,
            version,
            edits,
            structure,
            components.size ? components : undefined,
        );
        for (const [target, body] of components) {
            const name = relative(project.root, target);
            // A later Remove step can drop a provisional import.
            if (! single.dependencies.includes(name)) continue;
            if (additions.some((f) => f.path === name && f.code === body)) continue;
            if (paths.has(name.toLowerCase()))
                throw Error('Choose distinct component names across drafts.');
            paths.add(name.toLowerCase());
            if (paths.size > 6) throw Error('Review up to six files including new components.');
            virtual.set(target, body);
            additions.push({ path: name, code: body, before: null });
        }
        const code = single.entry!.source;
        virtual.set(file, code);
        proposed.push({ path, version, before, code });
    }
    proposed.push(...additions);
    let stylesheet;
    if (theme) {
        if (! project.css || theme.path !== project.css || ! theme.path.endsWith('.css'))
            throw Error('Use the connected stylesheet.');
        if (proposed.length >= 6) throw Error('Select up to six files including the stylesheet.');
        const path = theme.path;
        const before = await readFile(await fileAt(project.root, path), 'utf8');
        if (hash(before) !== theme.version)
            throw new SourceConflict('Stylesheet changed. Refresh and review again.');
        const code = patchTheme(before, theme.edits);
        stylesheet = {
            path,
            originalVersion: theme.version,
            patch: patchFile(path, before, code),
            preview: { entry: { source: code }, inputs: [] },
        };
    }
    const files = [];
    for (const { path, before, code } of proposed) {
        const preview = await buildPreview(
            project,
            path,
            stylesheet ? { stylesheet: stylesheet.preview.entry.source } : undefined,
            undefined,
            virtual,
        );
        if (preview.entry?.source !== code)
            throw Error('The combined preview differs from the proposed changes for ' + path);
        const related = preview.dependencies.filter((p) => proposed.some((f) => f.path === p));
        files.push({
            path,
            preview,
            related,
            patch: patchFile(path, before, code),
            created: before === null,
        });
    }
    for (const { path, version } of proposed) {
        if (version === undefined) continue;
        const current = await readFile(await fileAt(project.root, path), 'utf8');
        if (hash(current) !== version)
            throw new SourceConflict(path + ' changed while building. Refresh and review again.');
    }
    await checkInputs(project, files);
    if (theme) {
        for (const [name, value] of Object.entries(theme.edits)) {
            const compiled = files
                .map((f) => f.preview.colors[name] ?? f.preview.theme?.design?.[name]?.value)
                .filter(Boolean);
            if (! compiled.length || compiled.some((v) => normalizedToken(v) !== normalizedToken(value)))
                throw Error('Cannot verify the compiled color for ' + name);
        }
        if (hash(await readFile(await fileAt(project.root, theme.path), 'utf8')) !== theme.version)
            throw new SourceConflict('Stylesheet changed during review.');
    }
    const patch = files.map((f) => f.patch).join('') + (stylesheet?.patch ?? '');
    const fingerprint = hash(
        JSON.stringify([
            project.id,
            patch,
            proposals.map((p) => p.version),
            stylesheet?.originalVersion,
            files.map((f) => [
                f.path,
                f.preview.version,
                f.preview.inputs,
                hash(f.preview.js),
                hash(f.preview.css),
            ]),
        ]),
    );
    return { files, patch, fingerprint, stylesheet };
}
