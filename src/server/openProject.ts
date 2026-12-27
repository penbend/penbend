import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { errorMessage } from '../core/utilities.ts';
import { type AppInput, forApp } from '../frameworks/shared/apps.ts';
import { SourceConflict, viteProject } from '../frameworks/shared/vite.ts';

import type { Project, SourceLink } from '../frameworks/shared/project.ts';

export interface ProjectLocation {
    links?: SourceLink[];
    images?: string;
    imageFolder?: string;
    root: string;
    css?: string;
    // More people use these files, so a change is only a patch.
    shared?: boolean;
    id?: string;
    name?: string;
}

// Read the file of a connection each time, so that a connection that is taken away stops at once.
export function readLocation(path: string): ProjectLocation {
    return existsSync(path)
        ? JSON.parse(readFileSync(path, 'utf8'))
        : {
              root:
                  process.argv[3] ||
                  fileURLToPath(new URL('../../examples/vue/atlas', import.meta.url)),
          };
}

export async function openProject(
    selected: ProjectLocation,
    input: { app?: AppInput; host?: { images?: string } },
): Promise<Project> {
    const connected = await viteProject(selected.root, selected.css);
    connected.links = selected.links;
    // A host with more teams names the folder for each request.
    connected.images = input.host?.images ?? selected.images;
    connected.imageFolder = selected.imageFolder;

    if (selected.id && selected.root !== connected.root) {
        throw new Error('The project path changed. Reconnect the folder.');
    }

    if (selected.id && selected.name) {
        connected.id = selected.id;
        connected.name = selected.name;
    }

    return forApp(connected, input.app);
}

// The editor can still show a project that the connection no longer has.
export function checkProject(project: Project, id: unknown): void {
    if (id !== project.id) {
        throw new SourceConflict('The connected project changed. Open Local Vite again.');
    }
}

export function failure(error: unknown): { conflict: boolean; disk?: string; error: string } {
    return {
        conflict: error instanceof SourceConflict,
        disk: error instanceof SourceConflict ? error.disk : undefined,
        error: errorMessage(error)
            .replace(new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g'), '')
            .slice(0, 480),
    };
}
