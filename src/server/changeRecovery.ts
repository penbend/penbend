import { randomUUID } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { destination } from '../frameworks/shared/destination.ts';
import { indexable, linkedSource, textFile } from '../frameworks/shared/project.ts';
import { link, open, rename, unlink } from '../frameworks/shared/projectWrites.ts';
import { holdsText } from '../frameworks/shared/scan.ts';
import {
    checkInputs,
    fileAt,
    hash,
    type Project,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { type Proposal, reviewChanges, type ThemeProposal } from './changeSet.ts';
import { addImages } from './images.ts';

interface Change {
    path: string;
    before: string | null;
    original: string | null;
    updated: string;
    stage: string;
}

interface Journal {
    project: string;
    id: string;
    files: Change[];
}

function journalPath(project: Project, storage: string): string {
    return join(storage, 'changes-' + project.id + '.json');
}

function check(allowed: () => boolean): void {
    if (! allowed()) {
        throw new SourceConflict('The connection changed. Reconnect the project before you save.');
    }
}

async function durableFile(file: string, code: string, mode = 0o600): Promise<void> {
    const handle = await open(file, 'wx', 0o600);

    try {
        await handle.writeFile(code);
        await handle.chmod(mode);
        await handle.sync();
    } finally {
        await handle.close();
    }
}

async function record(project: Project, storage: string, journal: Journal): Promise<void> {
    const path = journalPath(project, storage);
    const temp = path + '.' + randomUUID();
    await durableFile(temp, JSON.stringify(journal));

    try {
        await link(temp, path);
    } finally {
        await unlink(temp);
    }
}

async function readJournal(project: Project, storage: string): Promise<Journal | undefined> {
    let raw;

    try {
        raw = await readFile(journalPath(project, storage), 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
        }

        throw error;
    }

    const journal: Journal = JSON.parse(raw);

    if (
        journal.project !== project.id ||
        ! Array.isArray(journal.files) ||
        ! journal.files.length ||
        journal.files.length > 6 ||
        journal.files.some(
            (change) =>
                ! /^\.penbend-[a-f0-9-]{36}\.tmp$/.test(change.stage) ||
                (! indexable(change.path) && ! (holdsText(change.path) && change.before !== null)) ||
                (change.path.endsWith('.css') && change.before === null) ||
                (change.before === null
                    ? change.original !== null
                    : hash(change.before) !== change.original) ||
                ! /^[a-f0-9]{64}$/.test(change.updated),
        )
    ) {
        throw new Error('Invalid local update record.');
    }

    return journal;
}

async function contents(file: string): Promise<string> {
    const bytes = await readFile(file);
    const code = bytes.toString('utf8');

    if (! bytes.equals(Buffer.from(code))) {
        throw new SourceConflict('Source is no longer UTF-8.');
    }

    return code;
}

async function targetPath(project: Project, item: Change): Promise<string> {
    return item.before === null
        ? destination(project, item.path, true)
        : existingFile(project, item.path);
}

function existingFile(project: Project, path: string): Promise<string> {
    return indexable(path) ? fileAt(project.root, path) : textFile(project.root, path);
}

async function inspect(
    project: Project,
    item: Change,
): Promise<'original' | 'conflict' | 'updated'> {
    try {
        const file = await targetPath(project, item);

        if (item.before === null) {
            try {
                await destination(project, item.path);

                return 'original';
            } catch (error) {
                if (! (error instanceof SourceConflict)) {
                    throw error;
                }
            }

            // Keep the original stage as proof of ownership until the complete
            // operation has succeeded. Equal bytes alone don't prove ownership.
            const actual = await lstat(file);
            const stage = await lstat(join(dirname(file), item.stage));

            if (
                ! actual.isFile() ||
                ! stage.isFile() ||
                stage.dev !== actual.dev ||
                stage.ino !== actual.ino
            ) {
                return 'conflict';
            }
        }

        const digest = hash(await contents(file));

        if (digest === item.original) {
            return 'original';
        }

        if (digest === item.updated) {
            return 'updated';
        }
    } catch {
        /* The original failure still needs to reach the caller. */
    }

    return 'conflict';
}

export async function pendingChanges(
    project: Project,
    storage: string,
): Promise<
    { id: string; files: { path: string; before: string | null; state: string }[] } | undefined
> {
    const journal = await readJournal(project, storage);

    if (! journal) {
        return;
    }

    const files = await Promise.all(
        journal.files.map(async (change) => ({
            path: change.path,
            before: change.before,
            state: await inspect(project, change),
        })),
    );

    return { id: journal.id, files };
}

async function requireState(
    project: Project,
    change: Change,
    expected: 'original' | 'updated',
): Promise<void> {
    if ((await inspect(project, change)) !== expected) {
        throw new SourceConflict(
            change.path + ' changed during the update. Check your project before retrying.',
        );
    }
}

async function cleanup(project: Project, storage: string, journal: Journal): Promise<void> {
    for (const change of journal.files) {
        let file;

        try {
            file = await targetPath(project, change);
        } catch {
            continue;
        }

        const stage = join(dirname(file), change.stage);

        try {
            const staged = await lstat(stage);

            if (! staged.isFile()) {
                continue;
            }

            // An in-place edit to the new component also changes the staging
            // hard link. Release that link without touching the edited file.
            const current =
                change.before === null && staged.nlink > 1 ? await lstat(file) : undefined;

            if (
                (current?.dev === staged.dev && current.ino === staged.ino) ||
                hash(await contents(stage)) === change.updated
            ) {
                await unlink(stage);
            }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                throw error;
            }
        }
    }

    const current = await readJournal(project, storage);

    if (current?.id !== journal.id) {
        throw new SourceConflict('Recovery record changed.');
    }

    await unlink(journalPath(project, storage));
}

async function restore(project: Project, change: Change, allowed: () => boolean): Promise<void> {
    if ((await inspect(project, change)) === 'original') {
        return;
    }

    await requireState(project, change, 'updated');
    const file = await targetPath(project, change);

    if (change.before === null) {
        await requireState(project, change, 'updated');
        check(allowed);
        await unlink(file);

        return;
    }

    const temp = join(dirname(file), '.penbend-' + randomUUID() + '.tmp');
    await durableFile(temp, change.before, (await lstat(file)).mode & 0o777);

    try {
        await requireState(project, change, 'updated');
        check(allowed);
        await rename(temp, file);
    } catch (error) {
        await unlink(temp);
        throw error;
    }
}

export async function resolveChanges(
    project: Project,
    storage: string,
    id: string,
    operation: 'restore' | 'release',
    allowed: () => boolean,
): Promise<{ restored: boolean }> {
    check(allowed);
    const journal = await readJournal(project, storage);

    if (! journal || journal.id !== id) {
        throw new SourceConflict('Update record changed. Reopen Local Vite.');
    }

    if (operation === 'restore') {
        for (const change of journal.files) {
            if ((await inspect(project, change)) === 'conflict') {
                throw new SourceConflict(
                    change.path + ' changed externally. Download the original for manual recovery.',
                );
            }
        }

        for (const currentChange of [...journal.files].reverse()) {
            await restore(project, currentChange, allowed);
        }

        for (const f of journal.files) {
            await requireState(project, f, 'original');
        }
    } else if (operation !== 'release') {
        throw new Error('Unknown update recovery action.');
    }

    check(allowed);
    await cleanup(project, storage, journal);

    return { restored: operation === 'restore' };
}

// There is no atomic multi-path rename. Preserve the original bytes in private
// editor storage before staging, and leave the record available on interruption.
export async function applyChanges(
    project: Project,
    proposals: Proposal[],
    fingerprint: string,
    allowed: () => boolean,
    storage: string,
    afterWrite?: (path: string) => Promise<void>,
    theme?: ThemeProposal,
): ReturnType<typeof reviewChanges> {
    check(allowed);

    if (await readJournal(project, storage)) {
        throw new SourceConflict('Recover the interrupted update from Local Vite first.');
    }

    if (proposals.some((file) => linkedSource(project, file.path))) {
        throw new Error('Linked packages are read-only. Download the patch instead.');
    }

    const plan = await reviewChanges(project, proposals, theme);

    if (plan.fingerprint !== fingerprint) {
        throw new SourceConflict('The combined preview changed. Review again.');
    }

    await publishReviewed(
        project,
        [
            ...plan.files.filter((file) => file.created),
            // A text can be in another file only. The component then stays the same.
            ...proposals.flatMap((proposal, index) =>
                plan.files[index].patch
                    ? [{ ...plan.files[index], originalVersion: proposal.version }]
                    : [],
            ),
            ...plan.texts,
            ...(plan.stylesheet ? [plan.stylesheet] : []),
        ],
        allowed,
        storage,
        afterWrite,
    );

    return plan;
}

// This accepts only engine-generated previews. Neither endpoint accepts a
// client-provided source body. New components are always published first.
export async function publishReviewed(
    project: Project,
    files: {
        path: string;
        originalVersion?: string;
        preview: { entry?: { source: string }; inputs: [string, string][]; images?: string[] };
    }[],
    allowed: () => boolean,
    storage: string,
    afterWrite?: (path: string) => Promise<void>,
): Promise<void> {
    check(allowed);

    if (await readJournal(project, storage)) {
        throw new SourceConflict('Recover the interrupted update from Local Vite first.');
    }

    const journal: Journal = { project: project.id, id: randomUUID(), files: [] };

    if (files.length > 6 || ! files.some((file) => file.originalVersion !== undefined)) {
        throw new Error('Invalid update set.');
    }

    for (const currentFile of files) {
        let before: string | null = null;

        if (currentFile.originalVersion === undefined) {
            if (journal.files.some((item) => item.before !== null)) {
                throw new Error('Publish new components before their pages.');
            }

            await destination(project, currentFile.path, false);
        } else {
            before = await contents(await existingFile(project, currentFile.path));

            if (hash(before) !== currentFile.originalVersion) {
                throw new SourceConflict(currentFile.path + ' changed during review.');
            }
        }

        journal.files.push({
            path: currentFile.path,
            before,
            original: currentFile.originalVersion ?? null,
            updated: hash(currentFile.preview.entry!.source),
            stage: '.penbend-' + randomUUID() + '.tmp',
        });
    }

    check(allowed);
    await record(project, storage, journal);
    const published: Change[] = [];
    let removeImages: (() => Promise<void>) | undefined;

    try {
        removeImages = await addImages(
            project,
            files.map((file) => file.preview),
            allowed,
        );

        for (const [index, change] of journal.files.entries()) {
            const file = await targetPath(project, change);
            const stat = change.before === null ? undefined : await lstat(file);

            if (stat && stat.nlink !== 1) {
                throw new Error('Cannot update a hard-linked source.');
            }

            await durableFile(
                join(dirname(file), change.stage),
                files[index].preview.entry!.source,
                stat ? stat.mode & 0o777 : 0o644,
            );
        }

        for (const currentChange of journal.files) {
            await requireState(project, currentChange, 'original');
        }

        for (const f of journal.files) {
            const file = await targetPath(project, f);
            const stage = join(dirname(file), f.stage);

            if (! (await lstat(stage)).isFile() || hash(await contents(stage)) !== f.updated) {
                throw new SourceConflict('Staged content changed.');
            }

            await checkInputs(project, files);

            for (const prior of published) {
                await requireState(project, prior, 'updated');
            }

            await requireState(project, f, 'original');
            check(allowed);

            if (f.before === null) {
                await link(stage, file);
            } else {
                await rename(stage, file);
            }

            published.push(f);
            await afterWrite?.(f.path);
        }

        await checkInputs(project, files);
        check(allowed);

        for (const f of journal.files) {
            await requireState(project, f, 'updated');
        }
    } catch (error) {
        let incomplete = false;

        for (const f of published.reverse()) {
            // If a concurrent edit kept the new import, don't remove its dependency.
            if (incomplete && f.before === null) {
                continue;
            }

            try {
                await restore(project, f, allowed);
            } catch {
                incomplete = true;
            }
        }

        if (incomplete) {
            throw new SourceConflict('Partial update. Reopen Local Vite to recover the files.');
        }

        await cleanup(project, storage, journal);
        await removeImages?.();
        throw error;
    }

    await cleanup(project, storage, journal);
}
