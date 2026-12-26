import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { googleImport } from '../core/googleFonts.ts';
import { normalizedToken } from '../core/theme.ts';
import { family } from '../core/typography.ts';
import { type AppInput, forApp } from '../frameworks/shared/apps.ts';
import { frameFiles } from '../frameworks/shared/creation.ts';
import { componentFile, linkedSource, sourceLocation } from '../frameworks/shared/project.ts';
import { patchTheme } from '../frameworks/shared/theme.ts';
import {
    buildPreview,
    checkInputs,
    fileAt,
    hash,
    patchTexts,
    type Project,
    reviewPreview,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { reviewedImages } from './images.ts';

import type { NestedValues } from '../frameworks/shared/nested.ts';
import type { Structure } from '../frameworks/shared/structure.ts';
import type { CompiledPreview } from '../frameworks/shared/vite.ts';

export interface Proposal {
    path: string;
    version: string;
    edits: NestedValues;
    structure?: Structure;
    // The application that shows this file.
    app?: AppInput;
}

function validPath(path: string, allowOther = false): void {
    if (
        typeof path !== 'string' ||
        ! /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(vue|[jt]sx?|json|css)$/.test(path) ||
        (! allowOther && ! /\.(vue|jsx|tsx)$/.test(path))
    ) {
        throw new Error('Use simple project-relative component paths for patch export.');
    }
}

// Look ahead for the nearest unchanged line. The bounded window keeps large
// repeated templates cheap. A large rewrite falls back to one replacement.
function changedRanges(
    first: string[],
    second: string[],
): { a: number; b: number; endA: number; endB: number }[] {
    const ranges: { a: number; b: number; endA: number; endB: number }[] = [];
    let index = 0;
    let afterIndex = 0;
    let endA = first.length;
    let endB = second.length;

    while (endA && endB && first[endA - 1] === second[endB - 1]) {
        endA--;
        endB--;
    }

    while (index < endA || afterIndex < endB) {
        if (index < endA && afterIndex < endB && first[index] === second[afterIndex]) {
            index++;
            afterIndex++;
            continue;
        }

        const range = { a: index, b: afterIndex, endA, endB };
        const lookup = new Map<string, number>();

        for (let cursor = index; cursor < Math.min(endA, index + 48); cursor++) {
            if (! lookup.has(first[cursor])) {
                lookup.set(first[cursor], cursor);
            }
        }

        for (
            let currentCursor = afterIndex;
            currentCursor < Math.min(endB, afterIndex + 48);
            currentCursor++
        ) {
            const next = lookup.get(second[currentCursor]);

            if (next !== undefined && next + currentCursor < range.endA + range.endB) {
                range.endA = next;
                range.endB = currentCursor;
            }
        }

        ranges.push(range);
        index = range.endA;
        afterIndex = range.endB;
    }

    return ranges;
}

// Preserve each line terminator, split non-adjacent edits and supply the
// three context lines Git expects. Null marks a new file.
export function patchFile(path: string, before: string | null, after: string): string {
    validPath(path, true);

    if (before === after) {
        return '';
    }

    function split(text: string): RegExpMatchArray | [] {
        return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    }

    const beforeLines = split(before ?? '');
    const afterLines = split(after);
    const changes = changedRanges(beforeLines, afterLines);

    function lines(prefix: string, rows: string[]): string {
        return rows
            .map(
                (line) =>
                    prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n'),
            )
            .join('');
    }

    function range(start: number, end: number): string {
        return (end === start ? start : start + 1) + ',' + (end - start);
    }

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

    for (let index = 0; index < changes.length;) {
        const first = changes[index];
        const startA = Math.max(0, first.a - 3);
        const startB = Math.max(0, first.b - 3);
        let last: typeof first;
        let at = startA;
        let body = '';
        do {
            last = changes[index++];
            body +=
                lines(' ', beforeLines.slice(at, last.a)) +
                lines('-', beforeLines.slice(last.a, last.endA)) +
                lines('+', afterLines.slice(last.b, last.endB));
            at = last.endA;
        } while (index < changes.length && changes[index].a - at <= 6);

        const endA = Math.min(beforeLines.length, at + 3);
        const endB = Math.min(afterLines.length, last.endB + 3);
        result +=
            '@@ -' +
            range(startA, endA) +
            ' +' +
            range(startB, endB) +
            ' @@\n' +
            body +
            lines(' ', beforeLines.slice(at, endA));
    }

    return result;
}

export interface ThemeProposal {
    fonts?: string[];
    path: string;
    version: string;
    edits: Record<string, string>;
}

export interface ReviewedChanges {
    files: {
        path: string;
        preview: CompiledPreview;
        related: string[];
        patch: string;
        created: boolean;
    }[];
    patch: string;
    fingerprint: string;
    stylesheet: ReviewedFile | undefined;
    // Other files that hold a changed text, for example a language file.
    texts: ReviewedFile[];
    // The public paths of the new images.
    images: string[];
}

// A changed file without a preview of its own.
interface ReviewedFile {
    path: string;
    originalVersion: string;
    patch: string;
    preview: { entry: { source: string }; inputs: never[] };
}

function reviewedFile(path: string, before: string, code: string): ReviewedFile {
    return {
        path,
        originalVersion: hash(before),
        patch: patchFile(path, before, code),
        preview: { entry: { source: code }, inputs: [] },
    };
}

export async function reviewChanges(
    project: Project,
    proposals: Proposal[],
    theme?: ThemeProposal,
): Promise<ReviewedChanges> {
    if (! Array.isArray(proposals) || ! proposals.length || proposals.length > 6) {
        throw new Error('Select between one and six files.');
    }

    const paths = new Set<string>();

    for (const { path } of proposals) {
        validPath(path);

        if (paths.has(path.toLowerCase())) {
            throw new Error('Choose one draft per file.');
        }

        paths.add(path.toLowerCase());
    }

    const connection = linkedSource(project, proposals[0].path);

    if (
        proposals.some((file) => linkedSource(project, file.path) !== connection) ||
        (connection && theme)
    ) {
        throw new Error('Review each linked package separately.');
    }

    const virtual = new Map<string, string>();
    const proposed: {
        path: string;
        version?: string;
        before: string | null;
        code: string;
        app: Project;
    }[] = [];
    const additions: typeof proposed = [];
    const singles: CompiledPreview[] = [];
    const texts: ReviewedFile[] = [];

    for (const { path, version, edits, structure, app: input } of proposals) {
        const app = await forApp(project, input);
        const file = await componentFile(project, path);
        const before = await readFile(file, 'utf8');

        if (hash(before) !== version) {
            throw new SourceConflict(path + ' changed on disk. Refresh and review again.', before);
        }

        const components = await frameFiles(project, structure, path);

        if (connection && components.size) {
            throw new Error('Create new files in the original project.');
        }

        const single = await reviewPreview(
            app,
            path,
            version,
            edits,
            structure,
            components.size ? components : undefined,
            // The build of all files together shows the result. Here only the source counts, but the
            // imports of a new component are only known after a bundle.
            ! components.size,
        );

        for (const [target, body] of components) {
            const name = relative(project.root, target);

            // A later Remove step can drop a provisional import.
            if (! single.dependencies.includes(name)) {
                continue;
            }

            if (additions.some((file) => file.path === name && file.code === body)) {
                continue;
            }

            if (paths.has(name.toLowerCase())) {
                throw new Error('Choose distinct component names across drafts.');
            }

            paths.add(name.toLowerCase());

            if (paths.size > 6) {
                throw new Error('Review up to six files including new components.');
            }

            virtual.set(target, body);
            additions.push({ path: name, code: body, before: null, app });
        }

        const code = single.entry!.source;
        singles.push(single);
        virtual.set(file, code);
        proposed.push({ path, version, before, code, app });
    }

    for (const [path, { before, code }] of await patchTexts(project, singles)) {
        if (paths.has(path.toLowerCase())) {
            throw new Error('Save the draft of ' + path + ' first. It also holds a changed text.');
        }

        paths.add(path.toLowerCase());
        virtual.set(join(project.root, path), code);
        texts.push(reviewedFile(path, before, code));
    }

    if (paths.size > 6) {
        throw new Error('Review up to six files including the files that hold a text.');
    }

    proposed.push(...additions);
    let stylesheet;

    if (theme) {
        if (! theme.path.endsWith('.css') || ! proposed.some(({ app }) => app.css === theme.path)) {
            throw new Error('Use the connected stylesheet.');
        }

        if (paths.size >= 6) {
            throw new Error('Select up to six files including the stylesheet.');
        }

        const path = theme.path;
        const before = await readFile(await fileAt(project.root, path), 'utf8');

        if (hash(before) !== theme.version) {
            throw new SourceConflict('Stylesheet changed. Refresh and review again.');
        }

        let code = before;

        if (Object.keys(theme.edits).length || ! theme.fonts?.length) {
            code = patchTheme(before, theme.edits);
        }

        if (theme.fonts?.length) {
            const selected = new Set(
                proposals.flatMap(({ edits }) =>
                    Object.values(edits).map((edit) => {
                        const font = edit['font-family'];

                        return typeof font === 'string' ? family(font) : undefined;
                    }),
                ),
            );

            if (
                ! Array.isArray(theme.fonts) ||
                theme.fonts.length > 100 ||
                theme.fonts.some((font) => ! selected.has(font))
            ) {
                throw new Error('Choose a font from the reviewed changes.');
            }

            const imports = [...new Set(theme.fonts)].map(googleImport);
            const newline = before.includes('\r\n') ? '\r\n' : '\n';
            const header = /^(?:\uFEFF)?(?:@charset "[^"]+";\s*)?/i.exec(code)![0];
            code = header + imports.join(newline) + newline + code.slice(header.length);
        }

        stylesheet = reviewedFile(path, before, code);
    }

    const files = [];

    for (const { path, before, code, app } of proposed) {
        const styled = stylesheet?.path === app.css ? stylesheet : undefined;
        const preview = await buildPreview(
            app,
            path,
            styled && { stylesheet: styled.preview.entry.source },
            virtual,
        );

        if (preview.entry?.source !== code) {
            throw new Error('The combined preview differs from the proposed changes for ' + path);
        }

        const related = preview.dependencies.filter((currentPath) =>
            proposed.some((file) => file.path === currentPath),
        );
        files.push({
            path,
            css: app.css,
            preview,
            related,
            patch: patchFile(sourceLocation(project, path).path, before, code),
            created: before === null,
        });
    }

    for (const { path, version } of proposed) {
        if (version === undefined) {
            continue;
        }

        const current = await readFile(await componentFile(project, path), 'utf8');

        if (hash(current) !== version) {
            throw new SourceConflict(path + ' changed while building. Refresh and review again.');
        }
    }

    await checkInputs(project, files);

    if (theme) {
        for (const [name, value] of Object.entries(theme.edits)) {
            const compiled = files
                .filter((file) => file.css === theme.path)
                .map(
                    (file) =>
                        file.preview.colors[name] ?? file.preview.theme?.design?.[name]?.value,
                )
                .filter(Boolean);

            if (
                ! compiled.length ||
                compiled.some(
                    (currentValue) => normalizedToken(currentValue) !== normalizedToken(value),
                )
            ) {
                throw new Error('Cannot verify the compiled color for ' + name);
            }
        }

        if (
            hash(await readFile(await fileAt(project.root, theme.path), 'utf8')) !== theme.version
        ) {
            throw new SourceConflict('Stylesheet changed during review.');
        }
    }

    const patch = [...files, ...texts, ...(stylesheet ? [stylesheet] : [])]
        .map((file) => file.patch)
        .join('');
    const fingerprint = hash(
        JSON.stringify([
            project.id,
            patch,
            proposals.map((proposal) => proposal.version),
            stylesheet?.originalVersion,
            texts.map((file) => file.originalVersion),
            files.map((file) => [
                file.path,
                file.preview.version,
                file.preview.inputs,
                hash(file.preview.js),
                hash(file.preview.css),
            ]),
        ]),
    );

    const images = reviewedImages(files.map((file) => file.preview));

    return {
        files: files.map(({ css: _, ...file }) => file),
        patch,
        fingerprint,
        stylesheet,
        texts,
        images,
    };
}
