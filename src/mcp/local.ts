#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { imageFolder } from '../core/images.ts';
import { agentDesk } from '../server/agentWork.ts';
import { storageOf } from '../server/connections.ts';
import { createLibrary } from '../server/library.ts';
import { openDesign } from '../server/openDesigns.ts';
import {
    changedLayers,
    check,
    edit,
    type EditResult,
    finalize,
    getCanvas,
    getLayer,
    type Input,
    read as readCanvas,
} from './canvas.ts';
import { type Connection, projectTool } from './project.ts';
import { registry, type Tool, validate, withFile } from './tools.ts';

import type { Page } from '../core/model.ts';

interface ToolResponse {
    version?: number;
    [field: string]: unknown;
}

interface LocalSession {
    tools: Tool[];
    call(name: string, input: Input): Promise<ToolResponse>;
}

const mostDesigns = 200;

function versionOf(digest: string): number {
    return Number.parseInt(digest.slice(0, 13), 16) + 1;
}

// A design can be in a folder inside the folder that the editor opened.
function imagesOf(file: string): string | undefined {
    let folder = dirname(resolve(file));

    while (! existsSync(join(folder, imageFolder))) {
        if (folder === dirname(folder)) {
            return;
        }

        folder = dirname(folder);
    }

    return join(folder, imageFolder);
}

// The target is one design, or a folder with designs. A server for one design never reads another.
export function session(
    target: string,
    writable: boolean,
    connection?: Connection,
    home?: string,
): LocalSession {
    const only = target.endsWith('.penbend') ? basename(target) : undefined;
    const folder = realpathSync(only ? dirname(resolve(target)) : target);
    const library = createLibrary(folder);
    const desk = agentDesk(randomUUID(), home);
    const tools = registry
        .filter(
            (tool) =>
                (writable || ! ['edit', 'projectEdit'].includes(tool.mode)) &&
                (connection || ! ['project', 'projectEdit'].includes(tool.mode)) &&
                (process.env.PLAYWRIGHT_CORE || tool.mode !== 'render'),
        )
        .map((tool) => withFile(tool, ! only));

    async function names(): Promise<string> {
        const designs = await library.designs();

        return designs.length
            ? 'Pass file with one of these designs: ' +
                  designs
                      .slice(0, 20)
                      .map(({ file }) => file)
                      .join(', ')
            : 'The design folder is empty. Ask the person to save a design.';
    }

    // A server for one design does not tell the name of another one.
    async function describeOpen(path: string): Promise<{ open: boolean; note?: string }> {
        const open = await openDesign(folder, home);

        return only && open !== undefined && open !== path
            ? {
                  open: false,
                  note: 'The person has another design open. This server can only open this one.',
              }
            : { open: open === path };
    }

    async function chooseFile(given?: string): Promise<string> {
        if (only) {
            check(! given || given === only, 'This server can only open ' + only + '.');

            return only;
        }

        if (given) {
            return given;
        }

        const open = await openDesign(folder, home);
        check(
            open !== '',
            'The open design is not saved, so it has no file yet. Ask the person to save it first.',
        );
        check(open, 'No design is open in the editor. ' + (await names()));

        return open;
    }

    async function read(path: string): ReturnType<typeof library.open> {
        try {
            return await library.open(path);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                throw new Error('Unknown design ' + path + '. Call list_designs.', {
                    cause: error,
                });
            }

            throw error;
        }
    }

    return {
        tools,
        async call(name: string, args: Input): Promise<ToolResponse> {
            const spec = tools.find((tool) => tool.name === name);
            check(spec, 'Tool unavailable for this file.');
            validate(spec.inputSchema, args);

            if (name === 'list_designs') {
                const designs = only
                    ? [{ file: only }]
                    : (await library.designs()).slice(0, mostDesigns).map(({ file, changed }) => ({
                          file,
                          changed: new Date(changed).toISOString(),
                      }));

                const open = await openDesign(folder, home);

                return { designs, open: open && (! only || open === only) ? open : null };
            }

            const { file: given, ...input } = args;
            const path = await chooseFile(given as string | undefined);

            if (name === 'finish_working') {
                await desk.finish();

                return { finished: true };
            }

            const { document, revision } = await read(path);
            const version = versionOf(revision);
            const updating = ['edit', 'projectEdit'].includes(spec.mode);

            if (updating) {
                check(version === input.version, 'File changed. Call get_basic_info.');
            }

            function canvas(): Page {
                return getCanvas(document, input.canvas as string).page;
            }

            function show(layers?: string[]): Promise<void> {
                return desk.work(join(folder, path), input.canvas as string | undefined, layers);
            }

            if (name === 'set_agent_focus') {
                getLayer(canvas(), input.id as string);
                await show([input.id as string]);

                return { version, focus: input.id };
            }

            await show();

            if (spec.mode === 'read') {
                return {
                    ...readCanvas(document, name, input as Parameters<typeof readCanvas>[2]),
                    version,
                    file: path,
                    ...(name === 'get_basic_info' ? await describeOpen(path) : {}),
                };
            }

            if (spec.mode === 'render') {
                const { render } = await import('./render.ts');
                const images = imagesOf(join(folder, path));

                return { ...(await render(canvas(), input, connection, images)), version };
            }

            const result =
                spec.mode === 'edit'
                    ? await edit(document, name, input)
                    : await projectTool(
                          connection!,
                          name,
                          input as Parameters<typeof projectTool>[2],
                          input.canvas ? canvas() : undefined,
                      );

            if (! updating) {
                return { ...result, version };
            }

            finalize(document);
            const saved = await library.save(path, document, revision);
            await show(changedLayers(result as EditResult));

            return { ...result, version: versionOf(saved.revision) };
        },
    };
}

async function start(): Promise<void> {
    const [target, ...flags] = process.argv.slice(2);
    check(
        target?.endsWith('.penbend') || (target && statSync(target).isDirectory()),
        'Provide the path to a folder with designs, or to one .penbend file.',
    );
    const project = flags.indexOf('--project');
    const connection =
        project < 0 ? undefined : { root: resolve(flags[project + 1]), pages: storageOf };
    const host = session(target, flags.includes('--edit'), connection);
    const lines = createInterface({ input: process.stdin });

    function output(data: object): boolean {
        return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
    }

    for await (const line of lines) {
        let id = null;

        try {
            const currentMessage = JSON.parse(line);

            if (currentMessage.id === undefined) {
                continue;
            }

            id = currentMessage.id;

            if (currentMessage.method === 'initialize') {
                output({
                    id,
                    result: {
                        protocolVersion: '2025-06-18',
                        capabilities: { tools: {} },
                        serverInfo: { name: 'penbend', version: '1.0.0' },
                    },
                });
            } else if (currentMessage.method === 'ping') {
                output({ id, result: {} });
            } else if (currentMessage.method === 'tools/list') {
                output({
                    id,
                    result: {
                        tools: host.tools.map(
                            ({ name, description, inputSchema, annotations }) => ({
                                name,
                                description,
                                inputSchema,
                                annotations,
                            }),
                        ),
                    },
                });
            } else if (currentMessage.method === 'tools/call') {
                try {
                    const value = await host.call(
                        currentMessage.params.name,
                        currentMessage.params.arguments ?? {},
                    );
                    const content =
                        'png' in value
                            ? [{ type: 'image', data: value.png, mimeType: 'image/png' }]
                            : [{ type: 'text', text: JSON.stringify(value) }];
                    output({ id, result: { content } });
                } catch (currentError) {
                    output({
                        id,
                        result: {
                            isError: true,
                            content: [{ type: 'text', text: (currentError as Error).message }],
                        },
                    });
                }
            } else {
                output({ id, error: { code: -32601, message: 'Unknown method' } });
            }
        } catch {
            output({ id, error: { code: -32700, message: 'Invalid message' } });
        }
    }
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
    await start();
}
