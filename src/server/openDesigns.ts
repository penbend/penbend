import { join, relative } from 'node:path';

import { sharedRecords } from './sharedRecords.ts';

interface Tab {
    // The path in the design folder. A design that was never saved has none.
    path: string;
    // The ID of the project next to the design.
    project?: string;
    used: number;
    seen: number;
}

interface OpenDesigns {
    root: string;
    tabs: Tab[];
}

// A browser slows down a tab that nobody sees to one message each minute.
const longestSilence = 180_000;
// Another program only needs to know that the tab is still there.
const refreshTime = 30_000;

export interface TabList {
    show: (tab: string, path: string | null, used: boolean, project?: string) => Promise<void>;
    // The project in the tab that the person used last.
    project: () => string | undefined;
    close: () => void;
}

// The editor remembers which design each tab has, for the agents of the person.
export function openTabs(root: string, home?: string): TabList {
    const { write } = sharedRecords<OpenDesigns>('editor', home);
    const tabs = new Map<string, Tab>();
    let written = 0;
    let lastUsed = 0;

    return {
        project: () =>
            Array.from(tabs.values()).sort((first, second) => second.used - first.used)[0]?.project,
        async show(id, path, used, project) {
            const now = Date.now();
            const tab = tabs.get(id);
            const isNew = tab?.path !== (path ?? undefined) || used;

            if (path === null) {
                tabs.delete(id);
            } else {
                // Two tabs never have the same time, so there is always a last one.
                lastUsed = tab && ! used ? lastUsed : Math.max(now, lastUsed + 1);
                tabs.set(id, {
                    path,
                    project,
                    used: tab && ! used ? tab.used : lastUsed,
                    seen: now,
                });
            }

            if (isNew || now - written > refreshTime) {
                written = now;
                await write(tabs.size ? { root, tabs: [...tabs.values()] } : undefined);
            }
        },
        close: () => void write().catch(() => undefined),
    };
}

// The design in the folder that the person used last. Its path is empty if it has no file.
export async function openDesign(folder: string, home?: string): Promise<string | undefined> {
    const editors = await sharedRecords<OpenDesigns>('editor', home).read();
    const [last] = editors
        .flatMap(({ root, tabs }) => tabs.map((tab) => ({ ...tab, root })))
        .filter(({ seen }) => Date.now() - seen < longestSilence)
        .map((tab) => ({ ...tab, path: tab.path && relative(folder, join(tab.root, tab.path)) }))
        .filter(({ path, root }) => (path ? ! path.startsWith('..') : root === folder))
        .sort((first, second) => second.used - first.used);

    return last?.path;
}
