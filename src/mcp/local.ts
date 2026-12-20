#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

import { createLibrary } from '../server/library.ts';
import { check, edit, finalize, getCanvas, type Input, read } from './canvas.ts';
import { type Connection, projectTool } from './project.ts';
import { registry, validate } from './tools.ts';

const versionOf = (digest: string) => Number.parseInt(digest.slice(0, 13), 16) + 1;
export function session(file: string, writable: boolean, connection?: Connection) {
    const path = basename(file);
    const library = createLibrary(dirname(resolve(file)));
    const tools = registry.filter(t =>
        (writable || ! ['edit', 'projectEdit'].includes(t.mode)) &&
        (connection || ! ['project', 'projectEdit'].includes(t.mode)) &&
        (process.env.PLAYWRIGHT_CORE || t.mode !== 'render'));
    return {
        tools,
        async call(name: string, args: Input) {
            const spec = tools.find(t => t.name === name);
            check(spec, 'Tool unavailable for this file.');
            validate(spec.inputSchema, args);
            const { document, revision } = await library.open(path);
            const version = versionOf(revision);
            const updating = ['edit', 'projectEdit'].includes(spec.mode);
            if (updating) check(version === args.version, 'File changed. Call get_basic_info.');
            const canvas = () => getCanvas(document, args.canvas as string).page;
            if (spec.mode === 'read')
                return { ...read(document, name, args as Parameters<typeof read>[2]), version, file: path };
            if (spec.mode === 'render') {
                const { render } = await import('./render.ts');
                return { ...await render(canvas(), args, connection), version };
            }
            const result = spec.mode === 'edit' ? await edit(document, name, args) :
                await projectTool(connection!, name, args as Parameters<typeof projectTool>[2], args.canvas ? canvas() : undefined);
            if (! updating) return { ...result, version };
            finalize(document);
            const saved = await library.save(path, document, revision);
            return { ...result, version: versionOf(saved.revision) };
        },
    };
}

async function start() {
    const [file, ...flags] = process.argv.slice(2);
    check(file?.endsWith('.penbend'), 'Provide the path to one .penbend file.');
    const project = flags.indexOf('--project');
    const connection = project < 0 ? undefined : { root: resolve(flags[project + 1]) };
    const host = session(file, flags.includes('--edit'), connection);
    const lines = createInterface({ input: process.stdin });
    const output = (data: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
    for await (const line of lines) {
        let id = null;
        try {
            const msg = JSON.parse(line);
            if (msg.id === undefined) continue;
            id = msg.id;
            if (msg.method === 'initialize') output({ id, result: {
                protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'penbend', version: '1.0.0' },
            } });
            else if (msg.method === 'ping') output({ id, result: {} });
            else if (msg.method === 'tools/list')
                output({ id, result: { tools: host.tools.map(({ name, description, inputSchema, annotations }) =>
                    ({ name, description, inputSchema, annotations })) } });
            else if (msg.method === 'tools/call') {
                try {
                    const value = await host.call(msg.params.name, msg.params.arguments ?? {});
                    const content = 'png' in value
                        ? [{ type: 'image', data: value.png, mimeType: 'image/png' }]
                        : [{ type: 'text', text: JSON.stringify(value) }];
                    output({ id, result: { content } });
                } catch (e) {
                    output({ id, result: { isError: true, content: [{ type: 'text', text: (e as Error).message }] } });
                }
            } else output({ id, error: { code: - 32601, message: 'Unknown method' } });
        } catch {
            output({ id, error: { code: - 32700, message: 'Invalid message' } });
        }
    }
}
if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) await start();
