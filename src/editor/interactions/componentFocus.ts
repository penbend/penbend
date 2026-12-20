import {
    add,
    type Box,
    copy,
    empty,
    type Instance,
    node,
    ordered,
    type Page,
} from '../../core/model.ts';
import { drawnComponents } from '../../frameworks/vue/structure.ts';

export type ComponentFocus = Box & {
    owner: string
    site: string
    project: string
    path: string
    name: string
    saved?: Instance
    version?: string
}

export function definitionsFor(page: Page) {
    const result = new Map<string, { project: string; path: string; frame: Page }>();
    for (const n of page.nodes) {
        const project = n.source?.vite;
        if (project)
            for (const d of drawnComponents(n.source?.structure))
                result.set(project + '/' + d.path, { project, ...d });
    }
    return [...result.values()];
}

export function focusPage(page: Page, focus: ComponentFocus): Page | undefined {
    const owner = node(page, focus.owner);
    if (! owner) return;
    if (focus.saved) {
        const result = empty();
        const def = page.definitions?.find(
            (n) => n.source?.path === focus.saved!.path && n.source?.vite === focus.project,
        );
        const layer = add(result, 'vue', focus.x, focus.y);
        Object.assign(layer, {
            id: 'definition-' + focus.project + '-' + focus.path,
            name: focus.name,
            definitionVersion: def?.definitionVersion ?? focus.version,
            w: focus.w,
            h: focus.h,
            source: def?.source ?? focus.saved,
        });
        result.tokens = page.tokens;
        result.viteTokens = page.viteTokens;
        return result;
    }
    const frame = drawnComponents(owner.source?.structure).find((d) => d.path === focus.path)?.frame;
    if (! frame) return;
    const d = copy(frame);
    d.viteTokens = page.viteTokens;
    Object.assign(d.nodes[0], { x: focus.x, y: focus.y });
    return d;
}

// A projected subdocument edits the same undo history as its parent. Positions
// on the surrounding page are never stored as component-local coordinates.
export function mergeFocus(page: Page, focus: ComponentFocus, working: Page): Page {
    const d = copy(page);
    // Project colors belong to the canvas, even when changed inside a component.
    d.viteTokens = working.viteTokens;
    const root = working.nodes[0];
    if (! root || root.parent) throw Error('Keep the component root and edit its children.');
    if (focus.saved) {
        if (! root.source || root.source.path !== focus.saved.path || working.nodes.length !== 1)
            throw Error('Use the template controls for component layers.');
        d.tokens = working.tokens;
        d.definitions = (d.definitions ?? []).filter((n) => n.id !== root.id);
        if (root.source.structure || Object.keys(root.source.nested ?? {}).length)
            d.definitions.push(copy(root));
        return d;
    }
    if (root.kind !== 'frame' || ordered(working, root.id).length !== working.nodes.length - 1)
        throw Error('Draw or move layers inside the component frame.');
    const frame = copy(working);
    delete frame.viteTokens;
    Object.assign(frame.nodes[0], { x: 0, y: 0 });
    for (const layer of frame.nodes) if (layer.source) delete layer.source.stylesheet;
    for (const n of d.nodes) {
        if (n.source?.vite !== focus.project) continue;
        for (const step of n.source.structure?.steps ?? [])
            if (step.kind === 'component' && step.frame && step.path === focus.path) step.frame = frame;
    }
    return d;
}

export function reviewPage(page: Page): Page {
    const { definitions = [], ...rest } = page;
    return { ...rest, nodes: [...page.nodes, ...definitions] };
}
export function splitReview(page: Page): Page {
    const nodes = page.nodes.filter((n) => ! n.id.startsWith('definition-'));
    const definitions = page.nodes.filter(
        (n) =>
            n.id.startsWith('definition-') &&
            (n.source?.structure || Object.keys(n.source?.nested ?? {}).length),
    );
    return { ...page, nodes, definitions };
}
