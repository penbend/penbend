#!/usr/bin/env node
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { connections, type Input } from '../server/connections.ts';
import { launch } from '../server/server.ts';

const args = process.argv.slice(2);
const inputs: Input[] = [];
let directory = join(homedir(), 'Penbend');
let port = 4321;
let cloud: string | undefined;

function value(): string {
    const next = args.shift();

    if (! next || next.startsWith('--')) {
        throw new Error('Missing option value.');
    }

    return next;
}

while (args.length) {
    const flag = args.shift();
    const last = inputs.at(-1);

    if (flag === '--files') {
        directory = resolve(value());
    } else if (flag === '--port') {
        port = Number(value());
    } else if (flag === '--project') {
        inputs.push({ dir: value(), writable: false });
    } else if (flag === '--write' && last) {
        last.writable = true;
    } else if (flag === '--css' && last) {
        last.css = value();
    } else if (flag === '--cloud') {
        const url = new URL(value());

        if (
            url.protocol !== 'https:' &&
            ! (
                url.protocol === 'http:' &&
                ['localhost', '127.0.0.1', 'penbend.test', 'design-tool.test'].includes(
                    url.hostname,
                )
            )
        ) {
            throw new Error('Use an HTTPS or local Cloud URL.');
        }

        cloud = url.origin;
    } else if (flag === '--help') {
        console.log(
            'penbend [--files folder] [--port number] [--cloud URL] [--project trusted-folder [--css relative.css] [--write]] ...',
        );
        console.log(
            'Run inside a trusted Vue or React Vite project. Saved folders reopen read-only. Use --project . --write for reviewed Vue or React edits.',
        );
        process.exit(0);
    } else {
        throw new Error('Unknown option: ' + flag);
    }
}

await mkdir(directory, { recursive: true, mode: 0o700 });
const dist = fileURLToPath(new URL('../../dist', import.meta.url));
const folders = await connections(directory, inputs);

for (const project of folders.projects) {
    console.log(
        project.name,
        project.writable ? '(reviewed writes)' : '(read only)',
        project.css ?? '',
    );
}

process.once('SIGINT', () => process.exit(0));
process.once('SIGTERM', () => process.exit(0));
const server = await launch({
    dir: directory,
    dist,
    projects: folders.projects,
    folders,
    port,
    cloud,
});
console.log('Penbend · ' + server.url + '\nDesign folder · ' + directory);
