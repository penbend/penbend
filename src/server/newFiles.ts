import { randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { capabilities, isReact } from '../frameworks/adapter.ts';
import { instrumentReact } from '../frameworks/react/instrument.ts';
import { generate } from '../frameworks/shared/creation.ts';
import { destination } from '../frameworks/shared/destination.ts';
import { targets } from '../frameworks/shared/nested.ts';
import { catalogFile, type Entry } from '../frameworks/shared/scan.ts';
import {
    buildPreview,
    checkInputs,
    fileAt,
    hash,
    type Project,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { instrumentEntry } from '../frameworks/vue/instrument.ts';
import { publishReviewed } from './changeRecovery.ts';
import { patchFile } from './changeSet.ts';
import { addImages, reviewedImages } from './images.ts';

import type { Creation } from '../core/creation.ts';
import type { CompiledPreview } from '../frameworks/shared/vite.ts';
import type { Stats } from 'node:fs';

async function existingPage(
    project: Project,
    path: string,
): Promise<{ file: string; source: string }> {
    if (typeof path !== 'string' || ! capabilities(path)) {
        throw new Error('Choose a project page.');
    }

    const file = await fileAt(project.root, path);

    if ((await lstat(file)).size > 2000000) {
        throw new Error('Page too large for insertion.');
    }

    const source = await readFile(file, 'utf8');

    if (catalogFile('project/' + path, source).type !== 'page') {
        throw new Error('Choose a page in Pages or Views.');
    }

    return { file, source };
}

// Reading the insertion choices parses the saved template without running Vite.
export interface InsertionTargets {
    version: string;
    layers: { id: string; name: string; line: number; inside: boolean; sibling: boolean }[];
}

export async function insertionTargets(project: Project, path: string): Promise<InsertionTargets> {
    const { source } = await existingPage(project, path);
    const { entry } = isReact(path) ? instrumentReact(source) : instrumentEntry(source);
    const all = targets(entry);
    const containers = new Set(
        all.filter((site) => site.tree?.close !== undefined).map((site) => site.start),
    );
    const layers = all
        .filter(
            (site) => site.tree && (containers.has(site.start) || containers.has(site.tree.parent)),
        )
        .map((site) => ({
            id: site.id,
            name: site.name,
            line: site.line,
            inside: containers.has(site.start),
            sibling: containers.has(site.tree!.parent),
        }));

    return { version: hash(source), layers };
}

export interface ReviewedFiles {
    files: {
        patch: string | undefined;
        originalVersion: string | undefined;
        preview: CompiledPreview;
        entry: Entry;
        path: string;
        code: string;
        isPage: boolean;
    }[];
    fingerprint: string;
    baseline: { js: string; css: string } | undefined;
    patch: string;
    images: string[];
}

export async function reviewFiles(
    project: Project,
    spec: Creation,
    includeBaseline = true,
): Promise<ReviewedFiles> {
    if (spec.page !== undefined) {
        await destination(project, spec.page, true);
    }

    if (spec.component !== undefined) {
        await destination(project, spec.component, false);
    }

    const sources = await generate(project, spec);
    const virtual = new Map(sources.map((file) => [join(project.root, file.path), file.code]));
    const insertion = spec.insert;
    let patch: string | undefined;
    let baseline: Awaited<ReturnType<typeof buildPreview>> | undefined;

    if (insertion !== undefined) {
        if (
            ! insertion ||
            spec.page !== undefined ||
            ! spec.component ||
            ! ['inside', 'before', 'after'].includes(insertion.placement)
        ) {
            throw new Error('Choose a new component and one existing page.');
        }

        const { path, version, id, placement } = insertion;

        if (
            typeof path !== 'string' ||
            isReact(path) !== isReact(spec.component) ||
            typeof id !== 'string' ||
            ! id ||
            id.length > 80
        ) {
            throw new Error('Invalid page insertion.');
        }

        const { file: target, source: before } = await existingPage(project, path);

        if (hash(before) !== version) {
            throw new SourceConflict('The page changed. Choose a layer again.');
        }

        // Keep generated components and their Tailwind candidates out of the saved view.
        if (includeBaseline) {
            baseline = await buildPreview(
                project,
                path,
                undefined,
                undefined,
                new Map([[target, before]]),
            );

            if (baseline.version !== version) {
                throw new SourceConflict('Unable to verify the saved page.');
            }
        }

        // Resolve imports against the virtual component, then compile both files
        // from their final sources so preview IDs match the published page.
        virtual.set(target, before);
        const candidate = await buildPreview(
            project,
            path,
            {
                before,
                edits: {},
                structure: {
                    version,
                    steps: [{ kind: 'component', id, placement, path: spec.component }],
                },
            },
            undefined,
            virtual,
        );
        const code = candidate.entry?.source;

        if (
            ! code ||
            code === before ||
            ! candidate.entry?.sites.some((site) => site.componentPath === spec.component)
        ) {
            throw new Error('The component could not be inserted at this layer.');
        }

        patch = patchFile(path, before, code);
        virtual.set(target, code);
        sources.push({ path, code, isPage: true });
    }

    const files = [];

    for (const file of sources) {
        const preview = await buildPreview(project, file.path, undefined, undefined, virtual);

        if (preview.entry?.source !== file.code) {
            throw new Error('Vite transformed the generated file. Check the project plugins.');
        }

        const imports = file.isPage
            ? [spec.component, spec.include]
            : (spec.frame?.nodes.map((layer) =>
                  layer.source?.path.slice(project.name.length + 1),
              ) ?? []);

        for (const path of imports) {
            if (path && ! preview.dependencies.includes(path)) {
                throw new Error('Unexpected import resolution for ' + path);
            }
        }

        const updating = file.path === insertion?.path;
        files.push({
            ...file,
            patch: updating ? patch : undefined,
            originalVersion: updating ? insertion.version : undefined,
            preview,
            entry: catalogFile(project.name + '/' + file.path, file.code),
        });
    }

    if (
        insertion &&
        hash(await readFile(await fileAt(project.root, insertion.path), 'utf8')) !==
            insertion.version
    ) {
        throw new SourceConflict('Page changed while building. Choose the layer again.');
    }

    await checkInputs(project, baseline ? [...files, { preview: baseline }] : files);
    const fingerprint = reviewHash(project, files);

    return {
        files,
        fingerprint,
        baseline: baseline && { js: baseline.js, css: baseline.css },
        patch: files.map((file) => file.patch ?? patchFile(file.path, null, file.code)).join(''),
        images: reviewedImages(files.map((file) => file.preview)),
    };
}

function reviewHash(
    project: Project,
    files: {
        path: string;
        code: string;
        originalVersion?: string;
        preview: { js: string; css: string; inputs: [string, string][] };
    }[],
): string {
    return hash(
        JSON.stringify([
            project.id,
            files.map((file) => [
                file.path,
                file.code,
                ...(file.originalVersion ? [file.originalVersion] : []),
                file.preview.inputs,
                hash(file.preview.js),
                hash(file.preview.css),
            ]),
        ]),
    );
}

interface Receipt {
    fingerprint: string;
    files: { path: string; isPage: boolean; digest: string; stage: string }[];
}

function receiptPath(project: Project, storage: string): string {
    return join(storage, 'creation-' + project.id + '.json');
}

async function receipt(project: Project, storage: string): Promise<Receipt | undefined> {
    let text;

    try {
        text = await readFile(receiptPath(project, storage), 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
        }

        throw error;
    }

    const info: Receipt = JSON.parse(text);

    if (
        ! /^[a-f0-9]{64}$/.test(info.fingerprint) ||
        ! Array.isArray(info.files) ||
        ! info.files.length ||
        info.files.length > 2 ||
        info.files.some(
            (file) =>
                ! /^\.penbend-[a-f0-9-]{36}\.tmp$/.test(file.stage) ||
                ! /^[a-f0-9]{64}$/.test(file.digest) ||
                typeof file.isPage !== 'boolean',
        )
    ) {
        throw new Error('Invalid local recovery record.');
    }

    return info;
}

async function saveReceipt(project: Project, storage: string, record: Receipt): Promise<void> {
    const path = receiptPath(project, storage);
    const temp = path + '.' + randomUUID();
    const handle = await open(temp, 'wx', 0o600);

    try {
        await handle.writeFile(JSON.stringify(record));
        await handle.sync();
        await link(temp, path);
    } finally {
        await handle.close();
        await unlink(temp);
    }
}

async function inspectFile(
    path: string,
    digest: string,
): Promise<
    | { match: boolean; code?: undefined; stat?: undefined }
    | { match: boolean; code: string; stat: Stats }
    | undefined
> {
    try {
        const stat = await lstat(path);

        if (! stat.isFile() || stat.size > 2000000) {
            return { match: false };
        }

        const bytes = await readFile(path);
        const code = bytes.toString('utf8');

        return { match: bytes.equals(Buffer.from(code)) && hash(code) === digest, code, stat };
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
        }

        throw error;
    }
}

interface InspectedFile {
    target: string;
    temp: string;
    state: string;
    code: string | undefined;
    cleanable: boolean | undefined;
    path: string;
    isPage: boolean;
    digest: string;
    stage: string;
}

async function inspectReceipt(project: Project, record: Receipt): Promise<InspectedFile[]> {
    const files = [];

    for (const file of record.files) {
        // A directory may have been moved or replaced with a link after a crash.
        // Never inspect or clean a stage through an unverified directory.
        let target: string;

        try {
            target = await destination(project, file.path, file.isPage, true);
        } catch {
            files.push({
                ...file,
                target: '',
                temp: '',
                state: 'missing',
                code: undefined,
                cleanable: false,
            });
            continue;
        }

        const temp = join(dirname(target), file.stage);
        const published = await inspectFile(target, file.digest);
        const stage = await inspectFile(temp, file.digest);
        const same =
            published?.stat &&
            stage?.stat &&
            published.stat.ino === stage.stat.ino &&
            published.stat.dev === stage.stat.dev;
        const stagedCode = stage?.match ? stage.code : undefined;
        let state;

        if (published?.match) {
            state = 'created';
        } else if (published) {
            state = 'conflict';
        } else if (stage?.match) {
            state = 'ready';
        } else {
            state = 'missing';
        }

        files.push({
            ...file,
            target,
            temp,
            state,
            code: published?.match ? published.code : stagedCode,
            cleanable: stage?.match || same,
        });
    }

    return files;
}

export async function pendingCreation(
    project: Project,
    storage: string,
): Promise<{ fingerprint: string; files: { path: string; state: string }[] } | undefined> {
    const record = await receipt(project, storage);

    if (! record) {
        return;
    }

    const files = await inspectReceipt(project, record);

    return {
        fingerprint: record.fingerprint,
        files: files.map(({ path, state }) => ({ path, state })),
    };
}

export async function recoverCreation(
    project: Project,
    storage: string,
    expected: string,
    action: 'finish' | 'release',
    allowed: () => boolean,
): Promise<{ finished: boolean }> {
    function check(): void {
        if (! allowed()) {
            throw new SourceConflict('Connection is read-only or changed.');
        }
    }

    check();
    const record = await receipt(project, storage);

    if (! record || record.fingerprint !== expected) {
        throw new SourceConflict('The recovery record changed. Reopen New files.');
    }

    const files = await inspectReceipt(project, record);

    if (action === 'finish') {
        if (
            files.some(
                (file) => file.state === 'conflict' || file.state === 'missing' || ! file.code,
            )
        ) {
            throw new SourceConflict(
                'One of the files is missing or changed. Keep existing files and review again.',
            );
        }

        if (files.some((file) => file.state === 'ready')) {
            const virtual = new Map(files.map((file) => [file.target, file.code!]));
            const verified = [];

            for (const currentFile of files) {
                verified.push({
                    path: currentFile.path,
                    code: currentFile.code!,
                    preview: await buildPreview(
                        project,
                        currentFile.path,
                        undefined,
                        undefined,
                        virtual,
                    ),
                });
            }

            if (reviewHash(project, verified) !== expected) {
                throw new SourceConflict(
                    'Compiled output changed since review. Release and review again.',
                );
            }

            for (const file of files) {
                check();

                if (file.state === 'created') {
                    if (! (await inspectFile(file.target, file.digest))?.match) {
                        throw new SourceConflict('A created file changed.');
                    }

                    continue;
                }

                await destination(project, file.path, file.isPage);

                if (! (await inspectFile(file.temp, file.digest))?.match) {
                    throw new SourceConflict('The staged file changed.');
                }

                await checkInputs(project, verified);
                check();
                await link(file.temp, file.target);
            }
        }
    } else if (action !== 'release') {
        throw new Error('Unknown recovery operation.');
    }

    check();
    const final = await inspectReceipt(project, record);

    if (action === 'finish' && final.some((file) => file.state !== 'created')) {
        throw new SourceConflict(
            'A target changed during recovery. Check the project before releasing.',
        );
    }

    for (const f of final) {
        if (f.cleanable) {
            await unlink(f.temp).catch((error) => {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
            });
        }
    }

    await unlink(receiptPath(project, storage));

    return { finished: action === 'finish' };
}

interface Staged {
    target: string;
    temp: string;
    code: string;
    published: boolean;
}

async function rollback(file: Staged): Promise<void> {
    const [stats, currentStats] = await Promise.all([lstat(file.target), lstat(file.temp)]);

    if (
        stats.ino !== currentStats.ino ||
        stats.dev !== currentStats.dev ||
        ! stats.isFile() ||
        (await readFile(file.target, 'utf8')) !== file.code
    ) {
        throw new Error('A published file changed during rollback.');
    }

    await unlink(file.target);
}

// Temporary files are on the target filesystem. A hard link publishes each
// complete file exclusively, including if another editor won the race.
export async function createFiles(
    project: Project,
    spec: Creation,
    expected: string,
    allowed: () => boolean,
    afterPublish?: (path: string) => Promise<void>,
    storage?: string,
): ReturnType<typeof reviewFiles> {
    function check(): void {
        if (! allowed()) {
            throw new SourceConflict(
                'Connection is read-only or changed. Reconnect before creating files.',
            );
        }
    }

    check();

    if (storage && (await receipt(project, storage))) {
        throw new SourceConflict('Open New files to check an interrupted creation.');
    }

    const result = await reviewFiles(project, spec, false);

    if (result.fingerprint !== expected) {
        throw new SourceConflict(
            'The proposed files or compiled dependencies changed. Review again.',
        );
    }

    if (spec.insert) {
        if (! storage) {
            throw new Error('Recovery storage is required when updating an existing page.');
        }

        await publishReviewed(project, result.files, allowed, storage, afterPublish);

        return result;
    }

    const staged: Staged[] = [];
    const record: Receipt = {
        fingerprint: expected,
        files: result.files.map((file) => ({
            path: file.path,
            isPage: file.isPage,
            digest: hash(file.code),
            stage: '.penbend-' + randomUUID() + '.tmp',
        })),
    };

    if (storage) {
        await saveReceipt(project, storage, record);
    }

    let removeImages: (() => Promise<void>) | undefined;

    try {
        removeImages = await addImages(
            project,
            result.files.map((file) => file.preview),
            allowed,
        );

        for (const [index, file] of result.files.entries()) {
            check();
            const target = await destination(project, file.path, file.isPage);
            const temp = join(dirname(target), record.files[index].stage);
            const handle = await open(temp, 'wx', 0o644);
            staged.push({ target, temp, code: file.code, published: false });

            try {
                await handle.writeFile(file.code, 'utf8');
                await handle.sync();
            } finally {
                await handle.close();
            }
        }

        for (const [currentIndex, file] of result.files.entries()) {
            const item = staged[currentIndex];
            await destination(project, file.path, file.isPage);

            if ((await readFile(item.temp, 'utf8')) !== file.code) {
                throw new SourceConflict('Staged content changed. Review again.');
            }

            await checkInputs(project, result.files);
            check();
            await link(item.temp, item.target);
            item.published = true;
            await afterPublish?.(file.path);
        }

        await checkInputs(project, result.files);
        check();

        for (const item of staged) {
            if (! (await inspectFile(item.target, hash(item.code)))?.match) {
                throw new SourceConflict('A target changed during creation. Check the project.');
            }
        }

        return result;
    } catch (error) {
        const kept: string[] = [];

        for (const item of staged.slice().reverse()) {
            if (item.published) {
                try {
                    await rollback(item);
                } catch {
                    kept.push(basename(item.target));
                }
            }
        }

        if (kept.length) {
            throw new SourceConflict(
                'Creation interrupted. Check these files before retrying: ' + kept.join(', '),
            );
        }

        await removeImages?.();
        throw error;
    } finally {
        await Promise.all(staged.map((item) => unlink(item.temp).catch(() => {})));

        if (storage) {
            await unlink(receiptPath(project, storage));
        }
    }
}
