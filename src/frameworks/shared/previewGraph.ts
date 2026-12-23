import { isReact } from '../adapter.ts';
import { indexable, type Project, sourcePath } from './project.ts';

import type { Plugin } from 'vite';

interface PreviewGraph {
    dependencies: Set<string>;
    inserted: Set<string>;
    relation: 'direct' | 'indirect' | 'dynamic' | 'none';
    // The start file imports this component, which then holds all pages.
    root: boolean;
    plugin: Plugin;
}

export function previewGraph(
    project: Project,
    component: string,
    generated: boolean,
    observed?: string,
    start?: string,
): PreviewGraph {
    const graph: PreviewGraph = {
        dependencies: new Set(),
        inserted: new Set(),
        relation: 'none',
        root: false,
        plugin: {
            name: 'penbend-preview-graph',
            enforce: 'pre',
            buildEnd(error): void {
                if (error) {
                    return;
                }

                graph.root =
                    !! start && !! this.getModuleInfo(start)?.importedIds.includes(component);

                // Walk from the page only. A preview provider may import unrelated components.
                const visited = new Set<string>();
                const deferred: string[] = [];
                // Vue may compile a TypeScript script block to a virtual submodule.
                // Its imports are still direct imports of the page.
                const direct = new Set(this.getModuleInfo(component)?.importedIds);

                for (const id of direct) {
                    if (! id.startsWith(component + '?vue&')) {
                        continue;
                    }

                    for (const dependency of this.getModuleInfo(id)?.importedIds ?? []) {
                        direct.add(dependency);
                    }
                }

                // Visit static paths first so they take precedence over a lazy path to the same module.
                for (const stack of [[component], deferred]) {
                    while (stack.length) {
                        const id = stack.pop()!;

                        if (visited.has(id)) {
                            continue;
                        }

                        visited.add(id);
                        const rel = sourcePath(project, id);

                        if (
                            id !== component &&
                            (rel.endsWith('.vue') || isReact(rel)) &&
                            indexable(rel)
                        ) {
                            graph.dependencies.add(rel);
                        }

                        if (id === observed) {
                            if (stack === deferred) {
                                graph.relation = 'dynamic';
                            } else {
                                graph.relation = direct.has(id) ? 'direct' : 'indirect';
                            }
                        }

                        const info = this.getModuleInfo(id);

                        if (info) {
                            stack.push(...info.importedIds);
                            deferred.push(...info.dynamicallyImportedIds);
                        }
                    }
                }

                if (generated) {
                    // Also check generated imports, which have no template edit step.
                    for (const id of this.getModuleInfo(component)?.importedIds ?? []) {
                        graph.inserted.add(id);
                    }
                }

                if (! graph.inserted.size) {
                    return;
                }

                const pending = [...graph.inserted];
                const seen = new Set<string>();

                while (pending.length) {
                    const id = pending.pop()!;

                    if (id === component) {
                        throw new Error('This component would create a circular import.');
                    }

                    if (seen.has(id)) {
                        continue;
                    }

                    seen.add(id);
                    const info = this.getModuleInfo(id);

                    if (info) {
                        pending.push(...info.importedIds);
                    }
                }
            },
        },
    };

    return graph;
}
