import { randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { destination } from '../frameworks/shared/destination.ts';
import { checkInputs, fileAt, hash, type Project, SourceConflict } from '../frameworks/shared/vite.ts';
import { type Proposal, reviewChanges } from './changeSet.ts';

type Change = {
    path: string
    before: string | null
    original: string | null
    updated: string
    stage: string
}
type Journal = { project: string; id: string; files: Change[] }
const journalPath = (project: Project, storage: string) =>
    join(storage, 'changes-' + project.id + '.json');
function check(allowed: () => boolean) {
    if (! allowed()) throw new SourceConflict('Connection is read-only or changed.');
}
async function durableFile(file: string, code: string, mode = 0o600) {
    const handle = await open(file, 'wx', 0o600);
    try {
        await handle.writeFile(code);
        await handle.chmod(mode);
        await handle.sync();
    } finally {
        await handle.close();
    }
}
async function record(project: Project, storage: string, journal: Journal) {
    const path = journalPath(project, storage);
    const temp = path + '.' + randomUUID();
    await durableFile(temp, JSON.stringify(journal));
    try {
        await link(temp, path);
    } finally {
        await unlink(temp);
    }
}
async function readJournal(project: Project, storage: string) {
    let raw;
    try {
        raw = await readFile(journalPath(project, storage), 'utf8');
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
    }
    const journal: Journal = JSON.parse(raw);
    if (
        journal.project !== project.id ||
        ! Array.isArray(journal.files) ||
        ! journal.files.length ||
        journal.files.length > 6 ||
        journal.files.some(
            (f) =>
                ! /^\.penbend-[a-f0-9-]{36}\.tmp$/.test(f.stage) ||
                (! /\.(vue|[jt]sx)$/.test(f.path) && ! (f.path === project.css && f.before !== null)) ||
                (f.before === null ? f.original !== null : hash(f.before) !== f.original) ||
                ! /^[a-f0-9]{64}$/.test(f.updated),
        )
    )
        throw Error('Invalid local update record.');
    return journal;
}
async function contents(file: string) {
    const bytes = await readFile(file);
    const code = bytes.toString('utf8');
    if (! bytes.equals(Buffer.from(code))) throw new SourceConflict('Source is no longer UTF-8.');
    return code;
}
async function targetPath(project: Project, item: Change) {
    return item.before === null
        ? destination(project, item.path, false, true)
        : fileAt(project.root, item.path);
}
async function inspect(project: Project, item: Change) {
    try {
        const file = await targetPath(project, item);
        if (item.before === null) {
            try {
                await destination(project, item.path, false);
                return 'original';
            } catch (e) {
                if (! (e instanceof SourceConflict)) throw e;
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
            )
                return 'conflict';
        }
        const digest = hash(await contents(file));
        if (digest === item.original) return 'original';
        if (digest === item.updated) return 'updated';
    } catch { /* The original failure still needs to reach the caller. */ }
    return 'conflict';
}
export async function pendingChanges(project: Project, storage: string) {
    const journal = await readJournal(project, storage);
    if (! journal) return;
    const files = await Promise.all(
        journal.files.map(async (f) => ({
            path: f.path,
            before: f.before,
            state: await inspect(project, f),
        })),
    );
    return { id: journal.id, files };
}
async function requireState(project: Project, f: Change, expected: 'original' | 'updated') {
    if ((await inspect(project, f)) !== expected)
        throw new SourceConflict(
            f.path + ' changed during the update. Check your project before retrying.',
        );
}
async function cleanup(project: Project, storage: string, journal: Journal) {
    for (const f of journal.files) {
        let file;
        try {
            file = await targetPath(project, f);
        } catch {
            continue;
        }
        const stage = join(dirname(file), f.stage);
        try {
            const staged = await lstat(stage);
            if (! staged.isFile()) continue;
            // An in-place edit to the new component also changes the staging
            // hard link. Release that link without touching the edited file.
            const current = f.before === null && staged.nlink > 1 ? await lstat(file) : undefined;
            if (
                (current?.dev === staged.dev && current.ino === staged.ino) ||
                hash(await contents(stage)) === f.updated
            )
                await unlink(stage);
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        }
    }
    const current = await readJournal(project, storage);
    if (current?.id !== journal.id) throw new SourceConflict('Recovery record changed.');
    await unlink(journalPath(project, storage));
}
async function restore(project: Project, f: Change, allowed: () => boolean) {
    if ((await inspect(project, f)) === 'original') return;
    await requireState(project, f, 'updated');
    const file = await targetPath(project, f);
    if (f.before === null) {
        await requireState(project, f, 'updated');
        check(allowed);
        await unlink(file);
        return;
    }
    const temp = join(dirname(file), '.penbend-' + randomUUID() + '.tmp');
    await durableFile(temp, f.before, (await lstat(file)).mode & 0o777);
    try {
        await requireState(project, f, 'updated');
        check(allowed);
        await rename(temp, file);
    } catch (e) {
        await unlink(temp);
        throw e;
    }
}
export async function resolveChanges(
    project: Project,
    storage: string,
    id: string,
    operation: 'restore' | 'release',
    allowed: () => boolean,
) {
    check(allowed);
    const journal = await readJournal(project, storage);
    if (! journal || journal.id !== id)
        throw new SourceConflict('Update record changed. Reopen Local Vite.');
    if (operation === 'restore') {
        for (const f of journal.files)
            if ((await inspect(project, f)) === 'conflict')
                throw new SourceConflict(
                    f.path + ' changed externally. Download the original for manual recovery.',
                );
        for (const f of [...journal.files].reverse()) await restore(project, f, allowed);
        for (const f of journal.files) await requireState(project, f, 'original');
    } else if (operation !== 'release') throw Error('Unknown update recovery action.');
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
    theme?: import('./changeSet.ts').ThemeProposal,
) {
    check(allowed);
    if (await readJournal(project, storage))
        throw new SourceConflict('Recover the interrupted update from Local Vite first.');
    const plan = await reviewChanges(project, proposals, theme);
    if (plan.fingerprint !== fingerprint)
        throw new SourceConflict('The combined preview changed. Review again.');
    await publishReviewed(
        project,
        [
            ...plan.files.filter((file) => file.created),
            ...proposals.map((proposal, i) => ({ ...plan.files[i], originalVersion: proposal.version })),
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
        path: string
        originalVersion?: string
        preview: { entry?: { source: string }; inputs: [string, string][] }
    }[],
    allowed: () => boolean,
    storage: string,
    afterWrite?: (path: string) => Promise<void>,
) {
    check(allowed);
    if (await readJournal(project, storage))
        throw new SourceConflict('Recover the interrupted update from Local Vite first.');
    const journal: Journal = { project: project.id, id: randomUUID(), files: [] };
    if (files.length > 6 || ! files.some((f) => f.originalVersion !== undefined))
        throw Error('Invalid update set.');
    for (const f of files) {
        let before: string | null = null;
        if (f.originalVersion === undefined) {
            if (journal.files.some((item) => item.before !== null))
                throw Error('Publish new components before their pages.');
            await destination(project, f.path, false);
        } else {
            before = await contents(await fileAt(project.root, f.path));
            if (hash(before) !== f.originalVersion)
                throw new SourceConflict(f.path + ' changed during review.');
        }
        journal.files.push({
            path: f.path,
            before,
            original: f.originalVersion ?? null,
            updated: hash(f.preview.entry!.source),
            stage: '.penbend-' + randomUUID() + '.tmp',
        });
    }
    check(allowed);
    await record(project, storage, journal);
    const published: Change[] = [];
    try {
        for (const [i, f] of journal.files.entries()) {
            const file = await targetPath(project, f);
            const stat = f.before === null ? undefined : await lstat(file);
            if (stat && stat.nlink !== 1) throw Error('Cannot update a hard-linked source.');
            await durableFile(
                join(dirname(file), f.stage),
                files[i].preview.entry!.source,
                stat ? stat.mode & 0o777 : 0o644,
            );
        }
        for (const f of journal.files) await requireState(project, f, 'original');
        for (const f of journal.files) {
            const file = await targetPath(project, f);
            const stage = join(dirname(file), f.stage);
            if (! (await lstat(stage)).isFile() || hash(await contents(stage)) !== f.updated)
                throw new SourceConflict('Staged content changed.');
            await checkInputs(project, files);
            for (const prior of published) await requireState(project, prior, 'updated');
            await requireState(project, f, 'original');
            check(allowed);
            if (f.before === null) await link(stage, file);
            else await rename(stage, file);
            published.push(f);
            await afterWrite?.(f.path);
        }
        await checkInputs(project, files);
        check(allowed);
        for (const f of journal.files) await requireState(project, f, 'updated');
    } catch (e) {
        let incomplete = false;
        for (const f of published.reverse()) {
            // If a concurrent edit kept the new import, don't remove its dependency.
            if (incomplete && f.before === null) continue;
            try {
                await restore(project, f, allowed);
            } catch {
                incomplete = true;
            }
        }
        if (incomplete)
            throw new SourceConflict('Partial update. Reopen Local Vite to recover the files.');
        await cleanup(project, storage, journal);
        throw e;
    }
    await cleanup(project, storage, journal);
}
