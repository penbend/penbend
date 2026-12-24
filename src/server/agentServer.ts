import { realpath } from 'node:fs/promises';
import { basename, delimiter, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The installed package contains JavaScript and a checkout contains TypeScript.
const script = fileURLToPath(new URL('../mcp/local' + extname(import.meta.url), import.meta.url));

// The real path of Node can contain its version, and an update then removes it. An agent keeps the
// address for longer than that, so prefer the link to the same program in PATH.
export async function nodePath(program: string, path: string): Promise<string> {
    const target = await realpath(program);

    for (const folder of path.split(delimiter).filter(Boolean)) {
        const candidate = join(folder, basename(program));

        if ((await realpath(candidate).catch(() => '')) === target) {
            return candidate;
        }
    }

    return program;
}

export async function agentServer(): Promise<{ command: string; script: string }> {
    return { command: await nodePath(process.execPath, process.env.PATH ?? ''), script };
}
