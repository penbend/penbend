#!/usr/bin/env node
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { connections, type Input } from '../server/connections.ts';
import { launch } from '../server/server.ts';

interface Settings {
    inputs: Input[];
    directory: string;
    port: number;
    cloud?: string;
}

function cloudOrigin(address: string): string {
    const url = URL.parse(address);
    const local = ['localhost', '127.0.0.1', 'penbend.test'];

    if (
        url?.protocol !== 'https:' &&
        ! (url?.protocol === 'http:' && local.includes(url.hostname))
    ) {
        throw new Error('Use an HTTPS or local Cloud URL.');
    }

    return url.origin;
}

function portNumber(text: string): number {
    const port = Number(text);

    if (! Number.isInteger(port) || port < 0 || port > 65_535) {
        throw new Error('Use a port number from 0 to 65535.');
    }

    return port;
}

function readSettings(args: string[]): Settings {
    const settings: Settings = { inputs: [], directory: join(homedir(), 'Penbend'), port: 4321 };

    function value(flag: string): string {
        const next = args.shift();

        if (! next || next.startsWith('--')) {
            throw new Error('Add a value after ' + flag + '.');
        }

        return next;
    }

    while (args.length) {
        const flag = args.shift()!;
        const last = settings.inputs.at(-1);

        if (flag === '--files') {
            settings.directory = resolve(value(flag));
        } else if (flag === '--port') {
            settings.port = portNumber(value(flag));
        } else if (flag === '--project') {
            settings.inputs.push({ dir: value(flag), writable: false });
        } else if (['--write', '--css'].includes(flag) && ! last) {
            throw new Error('Put ' + flag + ' after the --project that it belongs to.');
        } else if (flag === '--write') {
            last!.writable = true;
        } else if (flag === '--css') {
            last!.css = value(flag);
        } else if (flag === '--cloud') {
            settings.cloud = cloudOrigin(value(flag));
        } else if (flag === '--help') {
            console.log(
                'penbend [--files folder] [--port number] [--cloud URL] [--project trusted-folder [--css relative.css] [--write]] ...',
            );
            console.log(
                'Run inside a trusted Vue or React Vite project. Saved folders reopen read-only. Use --project . --write for reviewed Vue or React edits.',
            );
            process.exit(0);
        } else {
            throw new Error('Unknown option: ' + flag + '. Use --help to see all options.');
        }
    }

    return settings;
}

async function start(): Promise<void> {
    const { inputs, directory, port, cloud } = readSettings(process.argv.slice(2));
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

    const server = await launch({
        dir: directory,
        dist,
        projects: folders.projects,
        folders,
        port,
        cloud,
    });
    console.log('Penbend · ' + server.url + '\nDesign folder · ' + directory);
}

// A person can correct these problems. Only a mistake in Penbend itself needs a stack trace.
function explain(error: NodeJS.ErrnoException & { port?: number }): string {
    if (error.code === 'EADDRINUSE') {
        return `Port ${error.port} is in use. Stop the other program or choose a port with --port.`;
    }

    if (error.code === 'ENOENT') {
        return 'Cannot find ' + error.path + '.';
    }

    return (error.name === 'Error' ? error.message : error.stack) ?? String(error);
}

process.once('SIGINT', () => process.exit(0));
process.once('SIGTERM', () => process.exit(0));
start().catch((error) => {
    console.error(explain(error));
    process.exit(1);
});
