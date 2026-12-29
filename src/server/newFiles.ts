import { randomUUID } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { generate } from '../frameworks/shared/creation.ts';
import { destination } from '../frameworks/shared/destination.ts';
import { link, open, unlink } from '../frameworks/shared/projectWrites.ts';
import { catalogFile, type Entry } from '../frameworks/shared/scan.ts';
import {
    buildPreview,
    checkInputs,
    hash,
    type Project,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { patchFile } from './changeSet.ts';
import { addImages, reviewedImages } from './images.ts';

import type { Creation } from '../core/creation.ts';
import type { CompiledPreview } from '../frameworks/shared/vite.ts';
import type { Stats } from 'node:fs';

export interface ReviewedFiles {
    files: { preview: CompiledPreview; entry: Entry; path: string; code: string }[];
    fingerprint: string;
    patch: string;
    images: string[];
}

export async function reviewFiles(project: Project, spec: Creation): Promise<ReviewedFiles> {
    await destination(project, spec.component);
    const { path, code } = await generate(project, spec);
    const virtual = new Map([[join(project.root, path), code]]);
    const preview = await buildPreview(project, path, undefined, virtual);

    if (preview.entry?.source !== code) {
        throw new Error('Vite transformed the generated file. Check the project plugins.');
    }

    for (const { source } of spec.frame?.nodes ?? []) {
        const dependency = source?.path.slice(project.name.length + 1);

        if (dependency && ! preview.dependencies.includes(dependency)) {
            throw new Error('Unexpected import resolution for ' + dependency);
        }
    }

    const entry = catalogFile(project.name + '/' + path, code);
    const files = [{ path, code, preview, entry }];
    await checkInputs(project, files);

    return {
        files,
        fingerprint: reviewHash(project, files),
        patch: patchFile(path, null, code),
        images: reviewedImages([preview]),
    };
}

function reviewHash(
    project: Project,
    files: {
        path: string;
        code: string;
        preview: { js: string; css: string; inputs: [string, string][] };
    }[],
): string {
    return hash(
        JSON.stringify([
            project.id,
            files.map((file) => [
                file.path,
                file.code,
                file.preview.inputs,
                hash(file.preview.js),
                hash(file.preview.css),
            ]),
        ]),
    );
}

interface Receipt {
    fingerprint: string;
    files: { path: string; digest: string; stage: string }[];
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
                ! /^[a-f0-9]{64}$/.test(file.digest),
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
            target = await destination(project, file.path, true);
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
            throw new SourceConflict(
                'The connection changed. Reconnect the project before you save.',
            );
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
                    preview: await buildPreview(project, currentFile.path, undefined, virtual),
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

                await destination(project, file.path);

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
                'The connection changed. Reconnect the project before you save.',
            );
        }
    }

    check();

    if (storage && (await receipt(project, storage))) {
        throw new SourceConflict('Open New files to check an interrupted creation.');
    }

    const result = await reviewFiles(project, spec);

    if (result.fingerprint !== expected) {
        throw new SourceConflict(
            'The proposed files or compiled dependencies changed. Review again.',
        );
    }

    const staged: Staged[] = [];
    const record: Receipt = {
        fingerprint: expected,
        files: result.files.map((file) => ({
            path: file.path,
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
            const target = await destination(project, file.path);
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
            await destination(project, file.path);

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
