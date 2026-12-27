#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { imageFolder } from '../core/images.ts';
import { agentDesk } from '../server/agentWork.ts';
import { createLibrary, RevisionConflict } from '../server/library.ts';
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
    close(): Promise<void>;
}

const mostDesigns = 200;
const changedMessage = 'File changed. Call get_basic_info.';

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

// What the agent works with now. The editor sends this with each message, because the person can
// connect or open another project.
interface Context {
    projects: Connection[];
    // The ID of the project that the person has open.
    project?: string;
}

interface Limits {
    readOnly?: boolean;
    // The path of the only design that the agent can open.
    only?: string;
}

const instructions =
    'Penbend is a design tool. The person sees each change in the editor. Call get_basic_info first: it returns the design that the person has open. Pass its file to every other tool. Call finish_working after the last edit.';

// A path starts with the name of its project. Without a name, use the project that is open.
function projectFor({ path, project }: Input, { projects, project: open }: Context): Connection {
    const current = projects.find((item) => item.id === open) ?? projects[0];
    const name = typeof path === 'string' ? path.split('/')[0] : project;
    const found =
        projects.length === 1 || name === undefined || current?.name === name
            ? current
            : projects.find((item) => item.name === name);
    check(
        found,
        projects.length
            ? 'Use one of the projects: ' + projects.map((item) => item.name).join(', ') + '.'
            : 'No project is connected. Ask the person to connect a folder in Penbend.',
    );

    return found;
}

function hasRender(): boolean {
    try {
        createRequire(import.meta.url).resolve(process.env.PLAYWRIGHT_CORE || 'playwright-core');

        return true;
    } catch {
        return false;
    }
}

// The target is one design, or a folder with designs. A server for one design never reads another.
export function session(
    target: string,
    writable: boolean,
    connection?: Connection,
    home?: string,
): LocalSession {
    const only = target.endsWith('.penbend') ? basename(target) : undefined;
    const projects = connection ? [connection] : [];
    const { call, tools, close } = agentSession(
        only ? dirname(resolve(target)) : target,
        () => ({ projects }),
        { readOnly: ! writable, only },
        home,
    );

    return {
        call,
        close,
        tools: tools
            .filter(
                (tool) =>
                    (writable || ! ['edit', 'projectEdit'].includes(tool.mode)) &&
                    (connection || ! ['project', 'projectEdit'].includes(tool.mode)),
            )
            .map((tool) => withFile(tool, ! only)),
    };
}

// An agent reads the list of tools only once, so it has all of them.
function agentSession(
    target: string,
    contextNow: () => Context,
    { readOnly, only }: Limits = {},
    home?: string,
): LocalSession {
    const folder = realpathSync(target);
    const library = createLibrary(folder);
    const desk = agentDesk(randomUUID(), home);
    const tools = registry.filter((tool) => tool.mode !== 'render' || hasRender());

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
            const context = contextNow();
            const spec = tools.find((tool) => tool.name === name);
            check(
                spec && ! (readOnly && ['edit', 'projectEdit'].includes(spec.mode)),
                'Tool unavailable for this file.',
            );
            validate(withFile(spec, ! only).inputSchema, args);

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
                check(version === input.version, changedMessage);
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

                return { ...(await render(canvas(), input, context.projects, images)), version };
            }

            const result =
                spec.mode === 'edit'
                    ? await edit(document, name, input)
                    : await projectTool(
                          projectFor(input, context),
                          name,
                          input as Parameters<typeof projectTool>[2],
                          input.canvas ? canvas() : undefined,
                      );

            if (name === 'list_project_entries' && context.projects.length > 1) {
                Object.assign(result, { projects: context.projects.map((item) => item.name) });
            }

            if (! updating) {
                return { ...result, version };
            }

            finalize(document);
            const saved = await library.save(path, document, revision).catch((error) => {
                // The person or another agent saves at the same moment.
                check(
                    ! (error instanceof RevisionConflict) && error.code !== 'EEXIST',
                    changedMessage,
                );

                throw error;
            });
            await show(changedLayers(result as EditResult));

            return { ...result, version: versionOf(saved.revision) };
        },
        close: () => desk.finish(),
    };
}

async function start(): Promise<void> {
    const [target, ...flags] = process.argv.slice(2);
    check(
        target?.endsWith('.penbend') || (target && statSync(target).isDirectory()),
        'Provide the path to a folder with designs, or to one .penbend file.',
    );
    const project = flags.indexOf('--project');
    const connection = project < 0 ? undefined : { root: resolve(flags[project + 1]) };
    let context: Context = { projects: [] };
    // The editor starts this program for each agent that uses its address.
    const isHosted = flags.includes('--hosted');
    const host = isHosted
        ? agentSession(target, () => context)
        : session(target, flags.includes('--edit'), connection);
    const tools = isHosted ? host.tools.map((tool) => withFile(tool, true)) : host.tools;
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
            context = currentMessage.context ?? context;

            if (currentMessage.method === 'initialize') {
                output({
                    id,
                    result: {
                        protocolVersion: '2025-06-18',
                        capabilities: { tools: {} },
                        serverInfo: { name: 'penbend', version: '1.0.0' },
                        instructions,
                    },
                });
            } else if (currentMessage.method === 'ping') {
                output({ id, result: {} });
            } else if (currentMessage.method === 'tools/list') {
                output({
                    id,
                    result: {
                        tools: tools.map(({ name, description, inputSchema, annotations }) => ({
                            name,
                            description,
                            inputSchema,
                            annotations,
                        })),
                    },
                });
            } else if (currentMessage.method === 'tools/call') {
                try {
                    const value = await host.call(
                        currentMessage.params.name,
                        currentMessage.params.arguments ?? {},
                    );
                    const { png, ...others } = value;
                    const text = { type: 'text', text: JSON.stringify(png ? others : value) };
                    const content = png
                        ? [{ type: 'image', data: png, mimeType: 'image/png' }, text]
                        : [text];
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

    await host.close();
    // The configuration of a project can keep the program open.
    process.exit();
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
    await start();
}
