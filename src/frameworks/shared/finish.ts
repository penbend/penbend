import type { Plugin } from 'vite';

// A preview writes no files. A plugin that finishes a complete build, for example with a service
// worker, a site map or a report, would write to the project, or stop because a file is not there.
export function leaveOutFinish(): Plugin {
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
                plugin.generateBundle &&= withoutErrors(plugin.generateBundle);
            }
        },
    };
}

type GenerateBundle = NonNullable<Plugin['generateBundle']>;

// Some plugins put their styles in the result here, so this step runs. It cannot stop a preview.
function withoutErrors(hook: GenerateBundle): GenerateBundle {
    const run = typeof hook === 'function' ? hook : hook.handler;
    const handler: typeof run = async function (...input) {
        try {
            await run.apply(this, input);
        } catch {
            // The preview does not need the files of this plugin.
        }
    };

    return typeof hook === 'function' ? handler : { ...hook, handler };
}
