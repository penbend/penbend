import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';

import { errorMessage } from '../core/utilities.ts';
import { componentInputs } from '../frameworks/shared/creation.ts';
import { linkedSource, type SourceLink } from '../frameworks/shared/project.ts';
import { renderShared } from '../frameworks/shared/vite.ts';
import {
    applyDeclaration,
    applyPreview,
    applyTheme,
    indexProject,
    reviewDeclaration,
    reviewPreview,
    SourceConflict,
    viteProject,
} from '../frameworks/shared/vite.ts';
import { saveAnswer } from './answers.ts';
import { applyChanges, pendingChanges, resolveChanges } from './changeRecovery.ts';
import { reviewChanges, type ReviewedChanges } from './changeSet.ts';
import { buildImpact } from './impact.ts';
import {
    createFiles,
    insertionTargets,
    pendingCreation,
    recoverCreation,
    reviewFiles,
} from './newFiles.ts';
import { sourceStatus } from './sourceStatus.ts';

interface ProjectLocation {
    links?: SourceLink[];
    images?: string;
    imageFolder?: string;
    root: string;
    css?: string;
    write?: boolean;
    id?: string;
    name?: string;
}

function respond(data: unknown): void {
    // Config files and plugins can log to stdout before the response.
    process.stdout.write('\nCANVAS_RESULT ' + JSON.stringify(data) + '\n');
}

const path = resolve(process.argv[2]);

async function run(line: string): Promise<void> {
    try {
        const input = JSON.parse(line);
        const storage = dirname(path);

        if (path.startsWith(resolve(storage, 'vite-local-')) && ! existsSync(path)) {
            throw new Error('This local connection has been removed.');
        }

        function location(): ProjectLocation {
            return existsSync(path)
                ? JSON.parse(readFileSync(path, 'utf8'))
                : {
                      root:
                          process.argv[3] ||
                          fileURLToPath(new URL('../../examples/vue/atlas', import.meta.url)),
                      write: true,
                  };
        }

        const selected = location();
        const project = await viteProject(selected.root, selected.css);

        project.links = selected.links;
        project.images = selected.images;
        project.imageFolder = selected.imageFolder;

        if (selected.id && selected.root !== project.root) {
            throw new Error('The project path changed. Reconnect the folder.');
        }

        if (selected.id && selected.name) {
            project.id = selected.id;
            project.name = selected.name;
        }

        function canWrite(): boolean {
            if (
                (input.path && linkedSource(project, input.path)) ||
                (Array.isArray(input.files) &&
                    input.files.some((file: { path: string }) => linkedSource(project, file.path)))
            ) {
                return false;
            }

            const current = location();

            return (
                selected.write === true &&
                current.write === true &&
                current.root === project.root &&
                current.css === selected.css
            );
        }

        if (input.action === 'index') {
            respond({
                ...(await indexProject(project)),
                interrupted: await pendingChanges(project, storage),
                pending: await pendingCreation(project, storage),
                writable: canWrite(),
            });
        } else {
            if (input.id !== project.id) {
                throw new SourceConflict('The connected project changed. Open Local Vite again.');
            }

            process.chdir(project.root);
            const {
                action,
                path: target,
                consumer,
                version,
                edits,
                structure,
                entries,
                fingerprint,
            } = input;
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
                case 'targets':
                    result = await insertionTargets(project, target);
                    break;
                case 'inputs':
                    result = await componentInputs(project, target);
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
                case 'impact':
                    result = await buildImpact(project, consumer, input);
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
                case 'preview':
                    result = await renderShared(
                        project,
                        target,
                        structure,
                        input.shared,
                        input.pages,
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
            respond({
                ...result,
                ...(texts ? { stylesheet: css, texts: others } : {}),
                writable: canWrite(),
            });
        }
    } catch (error) {
        respond({
            conflict: error instanceof SourceConflict,
            disk: error instanceof SourceConflict ? error.disk : undefined,
            error: errorMessage(error)
                .replace(new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g'), '')
                .slice(0, 480),
        });
        process.exitCode = 1;
    }
}

// A build makes much garbage. Collect it before the heap grows by more than half.
setFlagsFromString('--heap-growing-percent=50');

// Each line is one command. The host decides if this process gets more than one.
for await (const line of createInterface({ input: process.stdin })) {
    await run(line);
}

// A plugin can keep the process open after its last command.
process.stdout.write('', () => process.exit());
