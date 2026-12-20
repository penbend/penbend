import { randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { capabilities, isReact } from '../frameworks/adapter.ts';
import { instrumentReact } from '../frameworks/react/instrument.ts';
import { generate } from '../frameworks/shared/creation.ts';
import { destination } from '../frameworks/shared/destination.ts';
import { catalogFile } from '../frameworks/shared/scan.ts';
import { buildPreview, checkInputs, fileAt, hash, type Project, SourceConflict } from '../frameworks/shared/vite.ts';
import { instrumentEntry } from '../frameworks/vue/instrument.ts';
import { targets } from '../frameworks/vue/nested.ts';
import { publishReviewed } from './changeRecovery.ts';
import { patchFile } from './changeSet.ts';

import type { Creation } from '../core/creation.ts';

async function existingPage(project: Project, path: string) {
    if (typeof path !== 'string' || ! capabilities(path)) throw Error('Choose a project page.');
    const file = await fileAt(project.root, path);
    if ((await lstat(file)).size > 2000000) throw Error('Page too large for insertion.');
    const source = await readFile(file, 'utf8');
    if (catalogFile('project/' + path, source).type !== 'page')
        throw Error('Choose a page in Pages or Views.');
    return { file, source };
}

// Reading the insertion choices parses the saved template without running Vite.
export async function insertionTargets(project: Project, path: string) {
    const { source } = await existingPage(project, path);
    const { entry } = isReact(path) ? instrumentReact(source) : instrumentEntry(source);
    const all = targets(entry);
    const containers = new Set(all.filter((s) => s.tree?.close !== undefined).map((s) => s.start));
    const layers = all
        .filter((s) => s.tree && (containers.has(s.start) || containers.has(s.tree.parent)))
        .map((s) => ({
            id: s.id,
            name: s.name,
            line: s.line,
            inside: containers.has(s.start),
            sibling: containers.has(s.tree!.parent),
        }));
    return { version: hash(source), layers };
}

export async function reviewFiles(project: Project, spec: Creation, includeBaseline = true) {
    if (spec.page !== undefined) await destination(project, spec.page, true);
    if (spec.component !== undefined) await destination(project, spec.component, false);
    const sources = await generate(project, spec);
    const virtual = new Map(sources.map((f) => [join(project.root, f.path), f.code]));
    const insertion = spec.insert;
    let patch: string | undefined;
    let baseline: Awaited<ReturnType<typeof buildPreview>> | undefined;
    if (insertion !== undefined) {
        if (
            ! insertion ||
            spec.page !== undefined ||
            ! spec.component ||
            ! ['inside', 'before', 'after'].includes(insertion.placement)
        )
            throw Error('Choose a new component and one existing page.');
        const { path, version, id, placement } = insertion;
        if (
            typeof path !== 'string' ||
            isReact(path) !== isReact(spec.component) ||
            typeof id !== 'string' ||
            ! id ||
            id.length > 80
        )
            throw Error('Invalid page insertion.');
        const { file: target, source: before } = await existingPage(project, path);
        if (hash(before) !== version) throw new SourceConflict('The page changed. Choose a layer again.');
        // Keep generated components and their Tailwind candidates out of the saved view.
        if (includeBaseline) {
            baseline = await buildPreview(
                project,
                path,
                undefined,
                undefined,
                new Map([[target, before]]),
            );
            if (baseline.version !== version)
                throw new SourceConflict('Unable to verify the saved page.');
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
            ! candidate.entry?.sites.some((s) => s.componentPath === spec.component)
        )
            throw Error('The component could not be inserted at this layer.');
        patch = patchFile(path, before, code);
        virtual.set(target, code);
        sources.push({ path, code, isPage: true });
    }
    const files = [];
    for (const file of sources) {
        const preview = await buildPreview(project, file.path, undefined, undefined, virtual);
        if (preview.entry?.source !== file.code)
            throw Error('Vite transformed the generated file. Check the project plugins.');
        const imports = file.isPage
            ? [spec.component, spec.include]
            : spec.frame?.nodes.map(n => n.source?.path.slice(project.name.length + 1)) ?? [];
        for (const path of imports) {
            if (path && ! preview.dependencies.includes(path))
                throw Error('Unexpected import resolution for ' + path);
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
        hash(await readFile(await fileAt(project.root, insertion.path), 'utf8')) !== insertion.version
    )
        throw new SourceConflict('Page changed while building. Choose the layer again.');
    await checkInputs(project, baseline ? [...files, { preview: baseline }] : files);
    const fingerprint = reviewHash(project, files);
    return {
        files,
        fingerprint,
        baseline: baseline && { js: baseline.js, css: baseline.css },
        patch: files.map((f) => f.patch ?? patchFile(f.path, null, f.code)).join(''),
    };
}

function reviewHash(
    project: Project,
    files: {
        path: string
        code: string
        originalVersion?: string
        preview: { js: string; css: string; inputs: [string, string][] }
    }[],
) {
    return hash(
        JSON.stringify([
            project.id,
            files.map((f) => [
                f.path,
                f.code,
                ...(f.originalVersion ? [f.originalVersion] : []),
                f.preview.inputs,
                hash(f.preview.js),
                hash(f.preview.css),
            ]),
        ]),
    );
}
type Receipt = {
    fingerprint: string
    files: { path: string; isPage: boolean; digest: string; stage: string }[]
}
function receiptPath(project: Project, storage: string) {
    return join(storage, 'creation-' + project.id + '.json');
}
async function receipt(project: Project, storage: string): Promise<Receipt | undefined> {
    let text;
    try {
        text = await readFile(receiptPath(project, storage), 'utf8');
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
    }
    const info: Receipt = JSON.parse(text);
    if (
        ! /^[a-f0-9]{64}$/.test(info.fingerprint) ||
        ! Array.isArray(info.files) ||
        ! info.files.length ||
        info.files.length > 2 ||
        info.files.some(
            (f) =>
                ! /^\.penbend-[a-f0-9-]{36}\.tmp$/.test(f.stage) ||
                ! /^[a-f0-9]{64}$/.test(f.digest) ||
                typeof f.isPage !== 'boolean',
        )
    )
        throw Error('Invalid local recovery record.');
    return info;
}
async function saveReceipt(project: Project, storage: string, record: Receipt) {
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
async function inspectFile(path: string, digest: string) {
    try {
        const stat = await lstat(path);
        if (! stat.isFile() || stat.size > 2000000) return { match: false };
        const bytes = await readFile(path);
        const code = bytes.toString('utf8');
        return { match: bytes.equals(Buffer.from(code)) && hash(code) === digest, code, stat };
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
    }
}
async function inspectReceipt(project: Project, record: Receipt) {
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
        const state = published?.match
            ? 'created'
            : published
              ? 'conflict'
              : stage?.match
                ? 'ready'
                : 'missing';
        files.push({
            ...file,
            target,
            temp,
            state,
            code: published?.match ? published.code : stage?.match ? stage.code : undefined,
            cleanable: stage?.match || same,
        });
    }
    return files;
}
export async function pendingCreation(project: Project, storage: string) {
    const record = await receipt(project, storage);
    if (! record) return;
    const files = await inspectReceipt(project, record);
    return { fingerprint: record.fingerprint, files: files.map(({ path, state }) => ({ path, state })) };
}

export async function recoverCreation(
    project: Project,
    storage: string,
    expected: string,
    action: 'finish' | 'release',
    allowed: () => boolean,
) {
    function check() {
        if (! allowed()) throw new SourceConflict('Connection is read-only or changed.');
    }
    check();
    const record = await receipt(project, storage);
    if (! record || record.fingerprint !== expected)
        throw new SourceConflict('The recovery record changed. Reopen New files.');
    const files = await inspectReceipt(project, record);
    if (action === 'finish') {
        if (files.some((f) => f.state === 'conflict' || f.state === 'missing' || ! f.code))
            throw new SourceConflict(
                'One of the files is missing or changed. Keep existing files and review again.',
            );
        if (files.some((f) => f.state === 'ready')) {
            const virtual = new Map(files.map((f) => [f.target, f.code!]));
            const verified = [];
            for (const f of files)
                verified.push({
                    path: f.path,
                    code: f.code!,
                    preview: await buildPreview(project, f.path, undefined, undefined, virtual),
                });
            if (reviewHash(project, verified) !== expected)
                throw new SourceConflict(
                    'Compiled output changed since review. Release and review again.',
                );
            for (const file of files) {
                check();
                if (file.state === 'created') {
                    if (! (await inspectFile(file.target, file.digest))?.match)
                        throw new SourceConflict('A created file changed.');
                    continue;
                }
                await destination(project, file.path, file.isPage);
                if (! (await inspectFile(file.temp, file.digest))?.match)
                    throw new SourceConflict('The staged file changed.');
                await checkInputs(project, verified);
                check();
                await link(file.temp, file.target);
            }
        }
    } else if (action !== 'release') throw Error('Unknown recovery operation.');
    check();
    const final = await inspectReceipt(project, record);
    if (action === 'finish' && final.some((f) => f.state !== 'created'))
        throw new SourceConflict('A target changed during recovery. Check the project before releasing.');
    for (const f of final)
        if (f.cleanable)
            await unlink(f.temp).catch((e) => {
                if (e.code !== 'ENOENT') throw e;
            });
    await unlink(receiptPath(project, storage));
    return { finished: action === 'finish' };
}

type Staged = { target: string; temp: string; code: string; published: boolean }
async function rollback(file: Staged) {
    const [a, b] = await Promise.all([lstat(file.target), lstat(file.temp)]);
    if (
        a.ino !== b.ino ||
        a.dev !== b.dev ||
        ! a.isFile() ||
        (await readFile(file.target, 'utf8')) !== file.code
    )
        throw Error('A published file changed during rollback.');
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
) {
    const check = () => {
        if (! allowed())
            throw new SourceConflict(
                'Connection is read-only or changed. Reconnect before creating files.',
            );
    };
    check();
    if (storage && (await receipt(project, storage)))
        throw new SourceConflict('Open New files to check an interrupted creation.');
    const result = await reviewFiles(project, spec, false);
    if (result.fingerprint !== expected)
        throw new SourceConflict('The proposed files or compiled dependencies changed. Review again.');
    if (spec.insert) {
        if (! storage) throw Error('Recovery storage is required when updating an existing page.');
        await publishReviewed(project, result.files, allowed, storage, afterPublish);
        return result;
    }
    const staged: Staged[] = [];
    const record: Receipt = {
        fingerprint: expected,
        files: result.files.map((f) => ({
            path: f.path,
            isPage: f.isPage,
            digest: hash(f.code),
            stage: '.penbend-' + randomUUID() + '.tmp',
        })),
    };
    if (storage) await saveReceipt(project, storage, record);
    try {
        for (const [i, file] of result.files.entries()) {
            check();
            const target = await destination(project, file.path, file.isPage);
            const temp = join(dirname(target), record.files[i].stage);
            const handle = await open(temp, 'wx', 0o644);
            staged.push({ target, temp, code: file.code, published: false });
            try {
                await handle.writeFile(file.code, 'utf8');
                await handle.sync();
            } finally {
                await handle.close();
            }
        }
        for (const [i, file] of result.files.entries()) {
            const item = staged[i];
            await destination(project, file.path, file.isPage);
            if ((await readFile(item.temp, 'utf8')) !== file.code)
                throw new SourceConflict('Staged content changed. Review again.');
            await checkInputs(project, result.files);
            check();
            await link(item.temp, item.target);
            item.published = true;
            await afterPublish?.(file.path);
        }
        await checkInputs(project, result.files);
        check();
        for (const item of staged) {
            if (! (await inspectFile(item.target, hash(item.code)))?.match)
                throw new SourceConflict('A target changed during creation. Check the project.');
        }
        return result;
    } catch (error) {
        const kept: string[] = [];
        for (const item of staged.slice().reverse()) {
            if (item.published)
                try {
                    await rollback(item);
                } catch {
                    kept.push(basename(item.target));
                }
        }
        if (kept.length)
            throw new SourceConflict(
                'Creation interrupted. Check these files before retrying: ' + kept.join(', '),
            );
        throw error;
    } finally {
        await Promise.all(staged.map((item) => unlink(item.temp).catch(() => {})));
        if (storage) await unlink(receiptPath(project, storage));
    }
}
