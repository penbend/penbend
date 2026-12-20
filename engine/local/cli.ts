#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { viteProject } from '../vite.ts';
import { launch } from './server.ts';

const args = process.argv.slice(2);
const inputs: { dir: string; css?: string; writable: boolean }[] = [];
let dir = join(homedir(), 'Penbend');
let port = 4321;
let cloud: string | undefined;
function value() {
    const next = args.shift();
    if (! next || next.startsWith('--')) throw Error('Missing option value.');
    return next;
}
while (args.length) {
    const flag = args.shift();
    const last = inputs.at(- 1);
    if (flag === '--files') dir = resolve(value());
    else if (flag === '--port') port = Number(value());
    else if (flag === '--project') inputs.push({ dir: value(), writable: false });
    else if (flag === '--write' && last) last.writable = true;
    else if (flag === '--css' && last) last.css = value();
    else if (flag === '--cloud') {
        const url = new URL(value());
        if (url.protocol !== 'https:' && ! (url.protocol === 'http:' && ['localhost', '127.0.0.1', 'penbend.test', 'design-tool.test'].includes(url.hostname)))
            throw Error('Use an HTTPS or local Cloud URL.');
        cloud = url.origin;
    } else if (flag === '--help') {
        console.log('penbend [--files folder] [--port number] [--cloud URL] [--project trusted-folder [--css relative.css] [--write]] ...');
        process.exit(0);
    } else throw Error('Unknown option: ' + flag);
}
await mkdir(dir, { recursive: true, mode: 0o700 });
const dist = fileURLToPath(new URL('../../dist', import.meta.url));
if (! inputs.length) inputs.push({ dir: fileURLToPath(new URL('../../samples/atlas', import.meta.url)), writable: false });
const projects = [];
for (const input of inputs) {
    const { id, name, root, css } = await viteProject(input.dir, input.css);
    const storage = join(homedir(), '.penbend', 'connections', id);
    await mkdir(storage, { recursive: true, mode: 0o700 });
    const config = join(storage, 'vite-local-' + randomUUID() + '.json');
    await writeFile(config, JSON.stringify({ root, css, write: input.writable }), { flag: 'wx', mode: 0o600 });
    process.once('exit', () => {
        try {
            unlinkSync(config);
        } catch { /* The connection may have been removed manually. */ }
    });
    projects.push({ id, name, config, writable: input.writable });
    console.log(name, input.writable ? '(reviewed writes)' : '(read only)');
}
process.once('SIGINT', () => process.exit(0));
process.once('SIGTERM', () => process.exit(0));
const server = await launch({ dir, dist, projects, port, cloud });
console.log('Penbend · ' + server.url + '\nDesign folder · ' + dir);
