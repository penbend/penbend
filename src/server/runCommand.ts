import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { viteApps } from '../frameworks/shared/apps.ts';
import { linkedSource } from '../frameworks/shared/project.ts';
import { outlineComponents, renderParts, renderShared } from '../frameworks/shared/vite.ts';
import {
    applyDeclaration,
    applyPreview,
    applyTheme,
    indexProject,
    reviewDeclaration,
    reviewPreview,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { saveAnswer } from './answers.ts';
import { applyChanges, pendingChanges, resolveChanges } from './changeRecovery.ts';
import { patchFile, reviewChanges, type ReviewedChanges } from './changeSet.ts';
import { openModules } from './moduleCache.ts';
import { createFiles, pendingCreation, recoverCreation, reviewFiles } from './newFiles.ts';
import { checkProject, failure, openProject, readLocation } from './openProject.ts';
import { type State } from './resultCache.ts';
import { sourceStatus } from './sourceStatus.ts';

// Run one command for a connection, and give its result to the host.
export async function run(
    input: any, // eslint-disable-line @typescript-eslint/no-explicit-any -- Each action checks its own input.
    path: string,
    respond: (data: object, used?: Set<string>) => void,
    state?: State,
): Promise<void> {
    try {
        const storage = dirname(path);

        if (path.startsWith(resolve(storage, 'vite-local-')) && ! existsSync(path)) {
            throw new Error('This local connection has been removed.');
        }

        const selected = readLocation(path);
        const project = await openProject(selected, input);
        const used = new Set<string>();
        project.used = used;

        if (state) {
            project.modules = await openModules(storage, project, state);
        }

        function canWrite(): boolean {
            if (
                (input.path && linkedSource(project, input.path)) ||
                (Array.isArray(input.files) &&
                    input.files.some((file: { path: string }) => linkedSource(project, file.path)))
            ) {
                return false;
            }

            const current = readLocation(path);

            return (
                selected.write === true &&
                current.write === true &&
                current.root === project.root &&
                current.css === selected.css
            );
        }

        if (input.action === 'index') {
            // The configuration of a project can read files in its own folder.
            process.chdir(project.root);
            const [index, apps] = await Promise.all([indexProject(project), viteApps(project)]);
            respond({
                ...index,
                apps,
                interrupted: await pendingChanges(project, storage),
                pending: await pendingCreation(project, storage),
                writable: canWrite(),
            });
        } else {
            checkProject(project, input.id);

            process.chdir(project.root);
            const { action, path: target, version, edits, structure, entries, fingerprint } = input;
            let result;

            if (
                ['create', 'apply', 'theme', 'batch', 'rule-apply'].includes(action) &&
                (await pendingChanges(project, storage))
            ) {
                throw new SourceConflict(
                    'An update was interrupted. Open Local Vite to recover it first.',
                );
            }

            if (action === 'batch' && (await pendingCreation(project, storage))) {
                throw new SourceConflict(
                    'A creation was interrupted. Open New files to recover first.',
                );
            }

            switch (action) {
                case 'rule':
                    {
                        const { baseline, preview, fingerprint } = await reviewDeclaration(
                            project,
                            input,
                        );
                        result = {
                            baseline,
                            preview: { css: preview.css, js: preview.js },
                            fingerprint,
                        };
                    }

                    break;
                case 'rule-apply':
                    result = await applyDeclaration(project, input, fingerprint, canWrite);
                    break;
                case 'answer':
                    result = await saveAnswer(project, input, canWrite);
                    break;
                case 'status':
                    result = { revisions: await sourceStatus(project, input.paths) };
                    break;
                case 'batch':
                    result = await applyChanges(
                        project,
                        input.files,
                        fingerprint,
                        canWrite,
                        storage,
                        undefined,
                        input.theme,
                    );
                    break;
                case 'restore':
                    result = await resolveChanges(
                        project,
                        storage,
                        input.record,
                        input.operation,
                        canWrite,
                    );
                    break;
                case 'changes':
                    result = await reviewChanges(project, input.files, input.theme);
                    break;
                case 'recover':
                    result = await recoverCreation(
                        project,
                        storage,
                        fingerprint,
                        input.operation,
                        canWrite,
                    );
                    break;
                case 'plan':
                    result = await reviewFiles(project, input.design);
                    break;
                case 'create':
                    result = await createFiles(
                        project,
                        input.design,
                        fingerprint,
                        canWrite,
                        undefined,
                        storage,
                    );
                    break;
                case 'review':
                    result = await reviewPreview(project, target, version, edits, structure);
                    break;
                case 'theme':
                    result = {
                        previews: await applyTheme(
                            project,
                            target,
                            version,
                            edits,
                            entries,
                            canWrite,
                        ),
                    };
                    break;
                case 'apply':
                    result = await applyPreview(
                        project,
                        target,
                        version,
                        edits,
                        canWrite,
                        structure,
                        fingerprint,
                    );
                    break;
                case 'outlines':
                    result = { outlines: await outlineComponents(project, input.paths) };
                    break;
                case 'parts':
                    {
                        const parts = await renderParts(project, input.parts);
                        result = {
                            parts: parts?.map(({ before, ...part }) => ({
                                ...part,
                                patch: patchFile(part.path, before, part.entry.source),
                            })),
                        };
                    }

                    break;
                case 'preview':
                    result = await renderShared(
                        project,
                        target,
                        structure,
                        input.shared,
                        input.pages,
                        ['layers', 'styles'].includes(input.outline) ? input.outline : undefined,
                    );
                    break;
                default:
                    throw new Error('Unknown preview action.');
            }

            // The client needs only the patch of a file without a preview.
            const { stylesheet, texts } = result as Partial<ReviewedChanges>;
            const [css, ...others] = [stylesheet, ...(texts ?? [])].map(
                (file) => file && { path: file.path, patch: file.patch },
            );
            respond(
                {
                    ...result,
                    ...(texts ? { stylesheet: css, texts: others } : {}),
                    writable: canWrite(),
                },
                used,
            );
        }

        // The answer is out, so this does not hold the person up.
        await project.modules?.save();
    } catch (error) {
        respond(failure(error));
        process.exitCode = 1;
    }
}
