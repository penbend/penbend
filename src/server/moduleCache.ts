import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import { packageStamp } from './packages.ts';
import {
    engineStamp,
    hash,
    readResult,
    resultFolder,
    type State,
    writeResult,
} from './resultCache.ts';

import type { Modules, Project, StoredModule, StoredSheet } from '../frameworks/shared/project.ts';

const component = /\.(vue|[jt]sx)$/;
const typeImport = /\bimport\s+(?:type\b|\{[^}]*\btype\s)[^'"]*['"]([^'"]+)['"]/g;

function fileOf(id: string): string {
    return id.split('?')[0];
}

// Two components of an application share most of their files. Keep the compiled files, so that another
// one only compiles its own files. A file that is not a component can change what many others
// become, for example a type, a plugin or the configuration, so then the store starts again.
export async function openModules(
    storage: string,
    project: Project,
    state: State,
): Promise<Modules> {
    const { root } = project;
    const key = hash(JSON.stringify([root, packageStamp(root), await engineStamp()]));
    const file = join(resultFolder(storage, root), 'modules-' + key + '.zst');
    const known = new Map<string, StoredModule>();
    const sheets = new Map<string, StoredSheet>();
    let changed = false;

    function sheetFile(name: string): string {
        return join(resultFolder(storage, root), 'sheet-' + hash(key + name) + '.zst');
    }

    if (existsSync(file)) {
        try {
            const saved: { state: State; modules: [string, StoredModule][] } = JSON.parse(
                await readResult(file),
            );
            const paths = new Set([...Object.keys(saved.state), ...Object.keys(state)]);
            const other = [...paths].filter((path) => saved.state[path] !== state[path]);
            const parts = other.filter(
                (path) => component.test(path) && path in saved.state && path in state,
            );
            changed = other.length > 0;

            if (parts.length === other.length) {
                const names = new Set(parts.map((path) => basename(path, extname(path))));
                const old = new Set(parts);

                for (const [id, module] of saved.modules) {
                    // A component can take a type from a component that changed.
                    const types = Array.from(module.source.matchAll(typeImport), ([, source]) =>
                        basename(source, extname(source)),
                    );

                    if (! old.has(fileOf(id)) && ! types.some((name) => names.has(name))) {
                        known.set(id, module);
                    }
                }
            }
        } catch {
            // A broken store is the same as no store.
        }
    }

    return {
        get: (id) => known.get(id),
        async add(id, code) {
            const path = fileOf(id);

            if (! known.has(id) && path in state) {
                const source = await readFile(join(root, path), 'utf8');

                // The styles of a component go through other steps, and not into its code.
                if (! /<style[\s>]/.test(source)) {
                    known.set(id, { code, source });
                    changed = true;
                }
            }
        },
        async sheet(name) {
            try {
                const saved = JSON.parse(await readResult(sheetFile(name)));

                // Each file of the project can use a new class.
                return JSON.stringify(saved.state) === JSON.stringify(state) ? saved : undefined;
            } catch {
                // There is no stylesheet yet.
            }
        },
        addSheet: (name, sheet) => sheets.set(name, sheet),
        async save() {
            const texts = Array.from(sheets, ([name, sheet]) =>
                writeResult(sheetFile(name), JSON.stringify({ state, ...sheet })),
            );

            if (changed && known.size) {
                texts.push(writeResult(file, JSON.stringify({ state, modules: [...known] })));
            }

            await Promise.all(texts);
        },
    };
}
