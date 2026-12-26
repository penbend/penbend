import {
    add,
    type Box,
    copy,
    empty,
    type Instance,
    node,
    ordered,
    type Page,
} from '../core/model.ts';
import { drawnComponents } from '../frameworks/shared/structure.ts';

import type { ChildView } from '../core/preview.ts';
import type { Site } from '../frameworks/shared/nested.ts';

export type ComponentFocus = Box & {
    parent?: ComponentFocus;
    owner: string;
    site: string;
    project: string;
    path: string;
    name: string;
    saved?: Instance;
    version?: string;
};

// A saved component opens in place on its page. A drawn component has its own frame.
export function mounted(focus?: ComponentFocus): focus is ComponentFocus & { saved: Instance } {
    return !! focus?.saved;
}

// The opened components, from the one on the page to the last one.
export function openedPath(focus: ComponentFocus): ComponentFocus[] {
    return focus.parent ? [...openedPath(focus.parent), focus] : [focus];
}

export function editable(
    source: Instance | undefined,
    path: string | undefined,
    focus?: ComponentFocus,
): boolean {
    if (! source?.vite || ! path || (focus && ! focus.saved)) {
        return false;
    }

    for (let ancestor = focus; ancestor; ancestor = ancestor.parent) {
        if (ancestor.path === path && ancestor.project === source.vite) {
            return false;
        }
    }

    // Extracted files need to be applied first. Drawn drafts can open from the canvas.
    return ! source.structure?.steps.some(
        (step) =>
            (step.kind === 'extract' || (focus && step.kind === 'component' && step.frame)) &&
            step.path === path,
    );
}

// The saved file of a component that another component uses.
export function definition(parent: Instance, path: string, exportName?: string): Instance {
    return {
        vite: parent.vite,
        stylesheet: parent.stylesheet,
        ...(parent.app && { app: parent.app }),
        path: parent.path.split('/')[0] + '/' + path,
        exportName,
        values: {},
    };
}

export function definitionsIn(
    parent: Instance,
    sites: Pick<Site, 'componentPath' | 'importName'>[],
): Instance[] {
    return sites
        .filter(({ componentPath }) => editable(parent, componentPath))
        .map(({ componentPath, importName }) => definition(parent, componentPath!, importName));
}

export function definitionsFor(page: Page): { project: string; path: string; frame: Page }[] {
    const result = new Map<string, { project: string; path: string; frame: Page }>();

    for (const layer of page.nodes) {
        const project = layer.source?.vite;

        if (project) {
            for (const file of drawnComponents(layer.source?.structure)) {
                result.set(project + '/' + file.path, { project, ...file });
            }
        }
    }

    return [...result.values()];
}

// The props and slot texts that the place of a component gives it. A preview of the component
// alone needs them to show the same. A default stays in the component, where it can change.
export function shownContent({
    fields,
    controlled,
    texts,
}: Pick<ChildView, 'fields' | 'controlled' | 'texts'>): Pick<Instance, 'values' | 'slots'> {
    const values: Instance['values'] = {};
    const slots: Record<string, string> = {};

    for (const { key, initial, isDefault } of [...fields, ...controlled]) {
        if (! isDefault && initial !== undefined && String(initial).length <= 1000) {
            values[key] = initial;
        }
    }

    for (const { key, value } of texts) {
        const name = key === '$text' ? 'default' : /^\$slot-([\w-]+)$/.exec(key)?.[1];

        if (name) {
            slots[name] = value;
        }
    }

    return Object.keys(slots).length ? { values, slots } : { values };
}

const views = new WeakMap<Instance, Map<string | undefined, Instance>>();

// A draft of a shared component looks like the application that it opens from. An edit that waits
// for the server checks that this is still the same object, so keep each view.
function inApp(source: Instance, { app, stylesheet }: Instance): Instance {
    if (source.app === app) {
        return source;
    }

    const known = views.get(source) ?? new Map<string | undefined, Instance>();
    const view = known.get(app) ?? { ...source, app, stylesheet };
    views.set(source, known.set(app, view));

    return view;
}

export function focusPage(page: Page, focus: ComponentFocus): Page | undefined {
    const owner = node(page, focus.owner);

    if (! owner) {
        return;
    }

    if (focus.saved) {
        const result = empty();
        const def = page.definitions?.find(
            (layer) =>
                layer.source?.path === focus.saved!.path && layer.source?.vite === focus.project,
        );
        const layer = add(result, 'vue', focus.x, focus.y);
        Object.assign(layer, {
            id: 'definition-' + focus.project + '-' + focus.path,
            name: focus.name,
            definitionVersion: def?.definitionVersion ?? focus.version,
            w: focus.w,
            h: focus.h,
            source: def ? inApp(def.source!, focus.saved) : focus.saved,
        });
        // Include edits to nested definitions when returning to their parent.
        result.definitions = page.definitions?.filter((item) => item !== def);
        result.tokens = page.tokens;
        result.viteTokens = page.viteTokens;

        return result;
    }

    const frame = drawnComponents(owner.source?.structure).find(
        (file) => file.path === focus.path,
    )?.frame;

    if (! frame) {
        return;
    }

    const currentPage = copy(frame);
    currentPage.viteTokens = page.viteTokens;
    Object.assign(currentPage.nodes[0], { x: focus.x, y: focus.y });

    return currentPage;
}

// A projected subdocument edits the same undo history as its parent. Positions
// on the surrounding page are never stored as component-local coordinates.
export function mergeFocus(page: Page, focus: ComponentFocus, working: Page): Page {
    const currentPage = copy(page);
    // Project colors belong to the canvas, even when changed inside a component.
    currentPage.viteTokens = working.viteTokens;
    const root = working.nodes[0];

    if (! root || root.parent) {
        throw new Error('Keep the component root and edit its children.');
    }

    if (focus.saved) {
        if (! root.source || root.source.path !== focus.saved.path || working.nodes.length !== 1) {
            throw new Error('Use the template controls for component layers.');
        }

        currentPage.tokens = working.tokens;
        currentPage.definitions = (currentPage.definitions ?? []).filter(
            (layer) => layer.id !== root.id,
        );

        if (
            root.source.itemLabels ||
            root.source.structure ||
            Object.keys(root.source.nested ?? {}).length
        ) {
            const definition = copy(root);
            const { values, slots } = focus.saved;
            Object.assign(definition.source!, { values, slots });

            if (! slots) {
                delete definition.source!.slots;
            }

            currentPage.definitions.push(definition);
        }

        return currentPage;
    }

    if (root.kind !== 'frame' || ordered(working, root.id).length !== working.nodes.length - 1) {
        throw new Error('Draw or move layers inside the component frame.');
    }

    const frame = copy(working);
    delete frame.viteTokens;
    Object.assign(frame.nodes[0], { x: 0, y: 0 });

    for (const layer of frame.nodes) {
        if (layer.source) {
            delete layer.source.stylesheet;
            delete layer.source.app;
        }
    }

    for (const currentLayer of currentPage.nodes) {
        if (currentLayer.source?.vite !== focus.project) {
            continue;
        }

        for (const step of currentLayer.source.structure?.steps ?? []) {
            if (step.kind === 'component' && step.frame && step.path === focus.path) {
                step.frame = frame;
            }
        }
    }

    return currentPage;
}

export function reviewPage(page: Page): Page {
    const { definitions = [], ...rest } = page;

    return { ...rest, nodes: [...page.nodes, ...definitions] };
}

export function splitReview(page: Page): Page {
    const nodes = page.nodes.filter((layer) => ! layer.id.startsWith('definition-'));
    const definitions = page.nodes.filter(
        (layer) =>
            layer.id.startsWith('definition-') &&
            (layer.source?.itemLabels ||
                layer.source?.structure ||
                Object.keys(layer.source?.nested ?? {}).length),
    );

    return { ...page, nodes, definitions };
}
