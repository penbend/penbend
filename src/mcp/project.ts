import { readFile } from 'node:fs/promises';

import { parse } from '@vue/compiler-dom';
import { parse as parseSfc } from '@vue/compiler-sfc';

import { add, type Page } from '../core/model.ts';
import { tokenLiteral } from '../core/theme.ts';
import { isReact } from '../frameworks/adapter.ts';
import { reactComponent } from '../frameworks/react/inspect.ts';
import { indexProject, previewFile, viteProject } from '../frameworks/shared/vite.ts';
import { declaredProps } from '../frameworks/vue/props.ts';
import { slotOutlets } from '../frameworks/vue/slotOutlets.ts';
import { check, type Input, parentId, primitives } from './canvas.ts';

export type Connection = { root: string; css?: string }
export async function catalog(source: Connection) {
    const project = await viteProject(source.root, source.css);
    const index = await indexProject(project);
    return { project, index };
}
export async function projectTool(connection: Connection, tool: string, a: {
    kind?: string; query?: string; token: string; value?: string; path: string
    values?: Input; x?: number; y?: number; parent?: string; w?: number; h?: number
}, page?: Page) {
    const { project, index } = await catalog(connection);
    if (tool === 'list_project_entries')
        return {
            project: index.name,
            stack: index.stack,
            entries: index.entries
                .filter(
                    (e) =>
                        (! a.kind || e.type === a.kind) &&
                        (! a.query || e.path.toLowerCase().includes(a.query.toLowerCase())),
                )
                .map((e) => ({ path: e.path, type: e.type, uses: e.uses })),
            skipped: index.skipped,
        };
    if (tool === 'get_project_tokens') return { tokens: index.entries.flatMap((e) => e.tokens) };
    if (tool === 'set_project_token') {
        check(
            page && project.css && /^--[\w-]+$/.test(a.token),
            'Use a token from the project stylesheet.',
        );
        const matches = index.entries
            .flatMap((e) => e.tokens)
            .filter((t) => t.path === project.name + '/' + project.css && t.name === a.token);
        const overrides = ((page.viteTokens ??= {})[project.id] ??= {});
        if (a.value === undefined) delete overrides[a.token];
        else {
            check(matches.length === 1, 'Expected one declaration in the project stylesheet.');
            const hex = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
            check(
                hex.test(matches[0].value) ? hex.test(a.value) : tokenLiteral(a.token, a.value),
                'Use a compatible CSS literal.',
            );
            overrides[a.token] = a.value;
        }
        return { token: a.token, value: overrides[a.token] ?? null };
    }
    const file = index.entries.find((e) => e.path === a.path);
    check(file, 'Use an exact indexed path from list_project_entries.');
    const source = await readFile(
        await previewFile(project.root, file.path.slice(project.name.length + 1)),
        'utf8',
    );
    if (tool === 'get_project_source') return { path: file.path, source };
    check(file.type !== 'css', 'Choose a component or page.');
    const required: string[] = [];
    let props: Record<string, string> = {},
        warning: string | undefined;
    const react = isReact(file.path);
    const slots = react ? {} as Record<string, string> : slotOutlets(parse(parseSfc(source).descriptor.template?.content ?? '').children);
    if (react) {
        const component = reactComponent(source);
        check(component, 'Choose a supported React export.');
        props = Object.fromEntries(component.fields.map(f => [f.key, f.kind]));
        required.push(...component.fields.filter(f => f.required).map(f => f.key));
        if (component.children) slots.default = '';
    } else try {
        props = declaredProps(source, required, file.path);
    } catch {
        warning = 'Some imported prop types could not be resolved.';
    }
    if (tool === 'inspect_component') return { file, props, required, slots, warning };
    check(page && tool === 'insert_component', 'Expected an insertion canvas.');
    const values = primitives(a.values);
    for (const [key, value] of Object.entries(values)) {
        check(
            props[key] === typeof value,
            'Unknown prop or incompatible type for ' + key + '. Inspect the component first.',
        );
    }
    const n = add(page, 'vue', a.x ?? 0, a.y ?? 0, parentId(page, a.parent));
    n.name = file.name.replace(/\.(vue|tsx|jsx)$/i, '');
    n.source = { path: file.path, exportName: file.exportName, vite: project.id, stylesheet: project.css, values };
    n.w = a.w ?? (file.type === 'page' ? 1440 : 360);
    n.h = a.h ?? (file.type === 'page' ? 960 : 240);
    return { id: n.id, path: file.path, required, warning };
}
