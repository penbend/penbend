import { isAbsolute, relative } from 'node:path';

import { packagesOf } from './filters.ts';
import { inProject } from './projectPaths.ts';

import type { Modules, StoredModule } from './project.ts';
import type { Plugin, ResolvedConfig } from 'vite';

interface StoredModules {
    plugin: Plugin;
    find: (id: string) => StoredModule | undefined;
}

type Transform = (this: unknown, code: string, id: string, ...rest: unknown[]) => unknown;

// Let the files that an earlier build compiled skip all steps of the project's plugins.
export function storedModules(
    root: string,
    modules: Modules | undefined,
    // A file that this build changes or marks in its own way.
    own: (file: string) => boolean,
    // A file that one plugin does not have to compile again.
    done: (id: string, plugin: string) => boolean,
): StoredModules {
    // The path in the project, if its compiled text can stay for another page.
    function nameOf(id: string): string | undefined {
        const [file, query] = id.split(/\?(.*)/s);
        const path = relative(root, file);

        if (
            modules &&
            isAbsolute(file) &&
            inProject(path) &&
            ! own(file) &&
            /\.(vue|[cm]?[jt]sx?)$/.test(file) &&
            (query === undefined || /^vue&type=script&/.test(query))
        ) {
            return relative(root, id);
        }
    }

    function find(id: string): StoredModule | undefined {
        const name = nameOf(id);

        return name === undefined ? undefined : modules!.get(name);
    }

    function skipStored({ plugins }: ResolvedConfig): void {
        for (const plugin of plugins as { name: string; transform?: unknown }[]) {
            const { transform } = plugin;
            const handler = (
                typeof transform === 'function'
                    ? transform
                    : (transform as { handler?: unknown } | undefined)?.handler
            ) as Transform | undefined;

            // The steps of Penbend know which files are in the store.
            if (! handler || plugin.name.startsWith('penbend-') || plugin.name === 'canvas-entry') {
                continue;
            }

            const step: Transform = function (code, id, ...rest) {
                return find(id) || done(id, plugin.name)
                    ? undefined
                    : handler.call(this, code, id, ...rest);
            };

            plugin.transform =
                typeof transform === 'function'
                    ? step
                    : { ...(transform as object), handler: step };
        }
    }

    return {
        find,
        plugin: {
            name: 'penbend-modules',
            enforce: 'pre',
            configResolved: skipStored,
            load: {
                filter: { id: { exclude: packagesOf(root) } },
                handler(id) {
                    const stored = find(id);

                    return stored && { code: stored.code, moduleType: 'js' };
                },
            },
            async buildEnd(error) {
                if (error || ! modules) {
                    return;
                }

                for (const id of this.getModuleIds()) {
                    const name = nameOf(id);
                    const code = name && this.getModuleInfo(id)?.code;

                    // These texts belong to one build, or to one page.
                    if (code && ! /__VITE_|PENBEND_PATH/.test(code)) {
                        await modules.add(name, code);
                    }
                }
            },
        },
    };
}
