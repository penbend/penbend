import { readFile } from 'node:fs/promises';

import { parse } from '@vue/compiler-dom';
import { parse as parseSfc } from '@vue/compiler-sfc';

import { type App, appOf, appsOf, largestApp } from '../core/apps.ts';
import { fileLabel, startSource } from '../core/instanceChanges.ts';
import { add, type Page, themeKey } from '../core/model.ts';
import { tokenLiteral } from '../core/theme.ts';
import { isReact } from '../frameworks/adapter.ts';
import { reactComponents } from '../frameworks/react/inspect.ts';
import { viteApps } from '../frameworks/shared/apps.ts';
import { indexProject, previewFile, viteProject } from '../frameworks/shared/vite.ts';
import { declaredProps } from '../frameworks/vue/props.ts';
import { needsText, slotOutlets } from '../frameworks/vue/slotOutlets.ts';
import { check, type Input, parentId, primitives } from './canvas.ts';

import type { Entry, Token } from '../frameworks/shared/scan.ts';

type ProjectResult =
    | {
          project: string;
          // The names of all projects, if the host has more of them.
          projects?: string[];
          stack: string[];
          apps?: Pick<App, 'name' | 'folder'>[];
          entries: (Pick<Entry, 'path' | 'type' | 'uses'> & { component?: string })[];
          skipped: number;
      }
    | { tokens: Token[] }
    | { token: string; value: string | null }
    | { path: string; source: string }
    | {
          file: Entry;
          props: Record<string, string>;
          required: string[];
          slots: Record<string, string>;
          warning?: string;
      }
    | { id: string; path: string; required: string[]; warning?: string };

export interface Connection {
    root: string;
    css?: string;
    // The editor keeps these when a folder moves, and the layers in a design use them.
    id?: string;
    name?: string;
}

export async function catalog(source: Connection): Promise<{
    project: Awaited<ReturnType<typeof viteProject>>;
    index: Awaited<ReturnType<typeof indexProject>> & { apps: App[] };
}> {
    const project = await viteProject(source.root, source.css);
    project.id = source.id ?? project.id;
    project.name = source.name ?? project.name;
    const [index, apps] = await Promise.all([indexProject(project), viteApps(project)]);

    return { project, index: { ...index, apps } };
}

// Find the application that an agent names. Its own words can differ in case.
function namedApp(apps: App[], name?: string): App | undefined {
    const app = apps.find((item) => item.name.toLowerCase() === name?.toLowerCase());
    check(
        app || name === undefined,
        'Use one of the apps: ' + apps.map((item) => item.name).join(', ') + '.',
    );

    return app;
}

export async function projectTool(
    connection: Connection,
    tool: string,
    input: {
        kind?: string;
        query?: string;
        token: string;
        value?: string;
        path: string;
        // One component of a file that exports more of them.
        component?: string;
        project?: string;
        app?: string;
        values?: Input;
        x?: number;
        y?: number;
        parent?: string;
        w?: number;
        h?: number;
    },
    page?: Page,
): Promise<ProjectResult> {
    const { project, index } = await catalog(connection);
    check(
        ! input.project || input.project === project.name,
        'This server only has the project ' + project.name + '.',
    );
    const apps = appsOf(index);
    const named = namedApp(apps, input.app);

    if (tool === 'list_project_entries') {
        const { query = '' } = input;
        const paths = index.entries.map(({ path }) => path);

        return {
            project: index.name,
            stack: index.stack,
            apps: apps.length ? apps.map(({ name, folder }) => ({ name, folder })) : undefined,
            entries: index.entries
                .filter(
                    (entry) =>
                        (! input.kind || entry.type === input.kind) &&
                        (entry.path + ' ' + (entry.exportName ?? ''))
                            .toLowerCase()
                            .includes(query.toLowerCase()),
                )
                .map(({ path, type, uses, exportName }) => ({
                    path,
                    type,
                    uses,
                    // A path is enough for a file with one component.
                    ...(paths.indexOf(path) !== paths.lastIndexOf(path) && {
                        component: exportName,
                    }),
                })),
            skipped: index.skipped,
        };
    }

    if (tool === 'get_project_tokens') {
        return { tokens: index.entries.flatMap((entry) => entry.tokens) };
    }

    if (tool === 'set_project_token') {
        namedApp(apps, input.app ?? (apps.length ? '' : undefined));
        const css = named?.css ?? project.css;
        check(
            page && css && /^--[\w-]+$/.test(input.token),
            'Use a token from the project stylesheet.',
        );
        const key = themeKey({ vite: project.id, app: named?.start });
        const matches = index.entries
            .flatMap((entry) => entry.tokens)
            .filter(
                (currentToken) =>
                    currentToken.path === project.name + '/' + css &&
                    currentToken.name === input.token,
            );
        page.viteTokens ??= {};
        page.viteTokens[key] ??= {};
        const overrides = page.viteTokens[key];

        if (input.value === undefined) {
            delete overrides[input.token];
        } else {
            check(matches.length === 1, 'Expected one declaration in the project stylesheet.');
            const hex = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
            check(
                hex.test(matches[0].value)
                    ? hex.test(input.value)
                    : tokenLiteral(input.token, input.value),
                'Use a compatible CSS literal.',
            );
            overrides[input.token] = input.value;
        }

        return { token: input.token, value: overrides[input.token] ?? null };
    }

    const file = index.entries.find(
        (entry) =>
            entry.path === input.path &&
            (input.component === undefined || entry.exportName === input.component),
    );
    check(file, 'Use an exact path and component from list_project_entries.');
    const source = await readFile(
        await previewFile(project.root, file.path.slice(project.name.length + 1)),
        'utf8',
    );

    if (tool === 'get_project_source') {
        return { path: file.path, source };
    }

    check(file.type !== 'css', 'Choose a component.');
    const required: string[] = [];
    let props: Record<string, string> = {};
    let warning: string | undefined;
    const react = isReact(file.path);
    const template = react ? '' : (parseSfc(source).descriptor.template?.content ?? '');
    const nodes = parse(template).children;
    const slots = slotOutlets(nodes);

    if (react) {
        const component = reactComponents(source).find(({ name }) => name === file.exportName);
        check(component, 'Choose a supported React export.');
        props = Object.fromEntries(component.fields.map((field) => [field.key, field.kind]));
        required.push(
            ...component.fields.filter((field) => field.required).map((field) => field.key),
        );

        if (component.children) {
            slots.default = '';
        }
    } else {
        try {
            props = declaredProps(source, required, file.path);
        } catch {
            warning = 'Some imported prop types could not be resolved.';
        }
    }

    if (tool === 'inspect_component') {
        return { file, props, required, slots, warning };
    }

    check(page && tool === 'insert_component', 'Expected an insertion canvas.');
    const values = primitives(input.values);

    for (const [key, value] of Object.entries(values)) {
        check(
            props[key] === typeof value,
            'Unknown prop or incompatible type for ' + key + '. Inspect the component first.',
        );
    }

    const layer = add(page, 'vue', input.x ?? 0, input.y ?? 0, parentId(page, input.parent));
    layer.name = fileLabel(file).replace(/\.(vue|tsx|jsx)$/i, '');
    const app = appOf(index, file.path) ?? named ?? largestApp(index);
    const instance = {
        path: file.path,
        exportName: file.exportName,
        vite: project.id,
        stylesheet: app ? app.css : project.css,
        ...(app && { app: app.start }),
    };
    const isEmpty = react ? 'default' in slots : needsText(nodes);
    layer.source = { ...startSource(instance, { needsText: isEmpty }), values };
    layer.w = input.w ?? 360;
    layer.h = input.h ?? 240;

    return { id: layer.id, path: file.path, required, warning };
}
