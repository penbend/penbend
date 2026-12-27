import { relative, sep } from 'node:path';

import { sharedRecords } from './sharedRecords.ts';

import type { LocalAgent } from '../core/agentWork.ts';

type Work = LocalAgent & { seen: number };

// An agent thinks between two tools. After this time, it is probably ready.
export const longestPause = 20_000;
// The editor asks for the changes each second.
const changeLife = 4000;

export interface AgentDesk {
    work: (file: string, canvas?: string, layers?: string[]) => Promise<void>;
    finish: () => Promise<void>;
}

// An MCP server tells the editor where its agent works.
export function agentDesk(id: string, home?: string): AgentDesk {
    const records = sharedRecords<Work>('agent', home);
    let current: Work | undefined;

    // The work of the agent is more important than the message about it.
    function write(): Promise<void> {
        return records.write(current).catch(() => undefined);
    }

    return {
        async work(file, canvas, layers = []) {
            const now = Date.now();
            const previous = current?.file === file ? current : undefined;
            const changes = (previous?.changes ?? []).filter(({ time }) => now - time < changeLife);

            if (canvas && layers.length) {
                changes.push({ canvas, layers, time: now });
            }

            current = { id, file, canvas: canvas ?? previous?.canvas, changes, seen: now };
            await write();
        },
        async finish() {
            current = undefined;
            await write();
        },
    };
}

// The agents that work in this design folder.
export async function agentsIn(root: string, home?: string): Promise<LocalAgent[]> {
    const agents = await sharedRecords<Work>('agent', home).read();

    return agents
        .filter(({ file, seen }) => file.startsWith(root + sep) && Date.now() - seen < longestPause)
        .map(({ id, file, canvas, changes }) => ({
            id,
            file: relative(root, file).replaceAll(sep, '/'),
            canvas,
            changes,
        }));
}
