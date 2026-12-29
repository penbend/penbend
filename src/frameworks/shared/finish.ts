import type { Plugin } from 'vite';

type Hook = 'generateBundle' | 'renderChunk';

// A preview writes no files. A plugin that finishes a complete build, for example with a service
// worker, a site map or a report, would write to the project, or stop because a file is not there.
// A plugin for another version of Vite can also fail in these steps. The preview then goes on
// without it, and the failed names tell the person which one it is.
export function leaveOutFinish(failed: Set<string>): Plugin {
    return {
        name: 'penbend-finish',
        configResolved({ plugins }): void {
            for (const plugin of plugins as Plugin[]) {
                // The plugins of Vite itself make the result of the build.
                if (plugin.name.startsWith('vite:')) {
                    continue;
                }

                delete plugin.writeBundle;
                delete plugin.closeBundle;
                // Some plugins put their styles in the result here, so these steps run.
                withoutErrors(plugin, 'renderChunk', () => failed.add(plugin.name));
                withoutErrors(plugin, 'generateBundle');
            }
        },
    };
}

function withoutErrors(plugin: Plugin, name: Hook, report?: () => void): void {
    const hook = plugin[name];

    if (! hook) {
        return;
    }

    const run = (typeof hook === 'function' ? hook : hook.handler) as (
        ...input: unknown[]
    ) => unknown;

    async function handler(this: unknown, ...input: unknown[]): Promise<unknown> {
        try {
            return await run.apply(this, input);
        } catch {
            report?.();
        }
    }

    Object.assign(plugin, {
        [name]: typeof hook === 'function' ? handler : { ...hook, handler },
    });
}
