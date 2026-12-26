#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { imageFolder } from '../core/images.ts';
import { storageOf } from '../server/connections.ts';
import { createLibrary } from '../server/library.ts';
import { check, edit, finalize, getCanvas, type Input, read } from './canvas.ts';
import { type Connection, projectTool } from './project.ts';
import { registry, validate } from './tools.ts';

import type { Page } from '../core/model.ts';

interface ToolResponse {
    version: number;
    [field: string]: unknown;
}

interface LocalSession {
    tools: typeof registry;
    call(name: string, input: Input): Promise<ToolResponse>;
}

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

export function session(file: string, writable: boolean, connection?: Connection): LocalSession {
    const path = basename(file);
    const library = createLibrary(dirname(resolve(file)));
    const tools = registry.filter(
        (tool) =>
            (writable || ! ['edit', 'projectEdit'].includes(tool.mode)) &&
            (connection || ! ['project', 'projectEdit'].includes(tool.mode)) &&
            (process.env.PLAYWRIGHT_CORE || tool.mode !== 'render'),
    );

    return {
        tools,
        async call(name: string, input: Input): Promise<ToolResponse> {
            const spec = tools.find((tool) => tool.name === name);
            check(spec, 'Tool unavailable for this file.');
            validate(spec.inputSchema, input);
            const { document, revision } = await library.open(path);
            const version = versionOf(revision);
            const updating = ['edit', 'projectEdit'].includes(spec.mode);

            if (updating) {
                check(version === input.version, 'File changed. Call get_basic_info.');
            }

            function canvas(): Page {
                return getCanvas(document, input.canvas as string).page;
            }

            if (spec.mode === 'read') {
                return {
                    ...read(document, name, input as Parameters<typeof read>[2]),
                    version,
                    file: path,
                };
            }

            if (spec.mode === 'render') {
                const { render } = await import('./render.ts');

                return { ...(await render(canvas(), input, connection, imagesOf(file))), version };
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

            return { ...result, version: versionOf(saved.revision) };
        },
    };
}

async function start(): Promise<void> {
    const [file, ...flags] = process.argv.slice(2);
    check(file?.endsWith('.penbend'), 'Provide the path to one .penbend file.');
    const project = flags.indexOf('--project');
    const connection =
        project < 0 ? undefined : { root: resolve(flags[project + 1]), pages: storageOf };
    const host = session(file, flags.includes('--edit'), connection);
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
