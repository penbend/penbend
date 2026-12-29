import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { isReact } from '../adapter.ts';
import { componentGraph } from './componentGraph.ts';
import { indexable, type Project, sourcePath } from './project.ts';

import type { Plugin } from 'vite';

interface PreviewGraph {
    dependencies: Set<string>;
    // The files that are there when the preview starts. The others load later.
    ready: Set<string>;
    inserted: Set<string>;
    // Each module that the component can reach, by the name in the build.
    reached: Set<string>;
    // The start file imports this component, which then holds all pages.
    root: boolean;
    plugin: Plugin;
}

export function previewGraph(
    project: Project,
    component: string,
    generated: boolean,
    sourceOf: (file: string) => string | Promise<string>,
    start?: string,
): PreviewGraph {
    const graph: PreviewGraph = {
        dependencies: new Set(),
        ready: new Set(),
        inserted: new Set(),
        reached: new Set(),
        root: false,
        plugin: {
            name: 'penbend-preview-graph',
            enforce: 'pre',
            async buildEnd(error): Promise<void> {
                if (error) {
                    return;
                }

                graph.root =
                    !! start && !! this.getModuleInfo(start)?.importedIds.includes(component);

                // Walk from the component only. A preview provider may import unrelated components.
                const first = [component];

                while (first.length) {
                    const id = first.pop()!;
                    const path = sourcePath(project, id);

                    if (! graph.ready.has(path)) {
                        graph.ready.add(path);
                        first.push(...(this.getModuleInfo(id)?.importedIds ?? []));
                    }
                }

                const stack = [component];

                while (stack.length) {
                    const id = stack.pop()!;

                    if (graph.reached.has(id)) {
                        continue;
                    }

                    graph.reached.add(id);
                    const rel = sourcePath(project, id);

                    if (
                        id !== component &&
                        (rel.endsWith('.vue') || isReact(rel)) &&
                        indexable(rel)
                    ) {
                        graph.dependencies.add(rel);
                    }

                    const info = this.getModuleInfo(id);
                    stack.push(
                        ...(info?.importedIds ?? []),
                        ...(info?.dynamicallyImportedIds ?? []),
                    );
                }

                const files = componentGraph({
                    root: project.root,
                    read: async (file) => sourceOf(file),
                    resolve: async (specifier, importer) =>
                        (await this.resolve(specifier, importer))?.id,
                });

                // The proposed code of a file can have a new component too. The ones that the file
                // already shows work in the application.
                if (generated) {
                    const known = existsSync(component)
                        ? await componentGraph({
                              root: project.root,
                              read: async (file) => readFile(file, 'utf8'),
                              resolve: async (specifier, importer) =>
                                  (await this.resolve(specifier, importer))?.id,
                          }).uses(component)
                        : new Set<string>();

                    for (const file of await files.uses(component)) {
                        if (! known.has(file)) {
                            graph.inserted.add(file);
                        }
                    }
                }

                if (await files.reaches(graph.inserted, component)) {
                    throw new Error('This component would create a circular import.');
                }
            },
        },
    };

    return graph;
}
