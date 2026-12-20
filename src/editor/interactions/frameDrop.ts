import { creationName, projectFolders } from '../../core/creation';
import { copy, node, type Page, type Point } from '../../core/model';
import { isolate } from '../../frameworks/vue/export';
import { createdComponents, type Step } from '../../frameworks/vue/structure';
import { childViews, previewFor } from '../preview/session';
import { dropTarget } from './templateDrag';

import type { Catalog } from '../preview/vite';

export function frameStep(
    page: Page,
    frameId: string,
    project: Catalog,
    target: {
        id: string
        slotKey?: string
        beforeLabel?: boolean
        placement: 'before' | 'after' | 'inside'
    },
    pagePath?: string,
): Step {
    const folder = projectFolders(project.folders, 'component')[0];
    if (! folder) throw Error('This project needs a Components folder for new components.');
    const selected = isolate(page, frameId);
    const frame = copy({
        nodes: selected.nodes,
        metrics: selected.metrics,
        tokens: selected.tokens,
        serial: selected.serial,
    });
    for (const n of frame.nodes) if (n.source) delete n.source.stylesheet;
    const paths = project.entries.map((e) => e.path.slice(project.name.length + 1));
    for (const n of page.nodes) {
        if (n.source?.vite === project.id)
            paths.push(...createdComponents(n.source.structure).map((c) => c.path));
    }
    const extension = pagePath?.slice(- 4) ?? '.vue';
    const name = creationName(frame.nodes[0].name, folder, paths, extension);
    return {
        kind: 'component',
        id: target.id,
        placement: target.placement,
        ...(target.slotKey ? { slotKey: target.slotKey, beforeLabel: target.beforeLabel } : {}),
        path: folder + '/' + name + extension,
        frame,
    };
}

// The moving frame may cover the hit point. Look through its entire subtree,
// but never through an unrelated drawing or out beyond the visible page.
export function frameDropAt(
    page: Page,
    moving: { id: string; point: Point; clientX: number; clientY: number },
) {
    const { id, point, clientX, clientY } = moving;
    const elements = document.elementsFromPoint(clientX, clientY);
    if (! elements[0]?.closest('.free-canvas') || elements[0].closest('.float')) return;
    const surface = elements.find(
        (el) =>
            el.matches('.world > [data-layer]:not(.board-name)') && el.getAttribute('data-layer') !== id,
    );
    const hit = surface && node(page, surface.getAttribute('data-layer'));
    const frame = node(page, id);
    if (! hit?.source?.vite || ! frame || hit.parent) return;
    const preview = previewFor(hit.source);
    if (! preview?.isPage) return;
    const { x, y, w, h } = hit;
    const local = { x: point.x - x, y: point.y - y };
    if (local.x < 0 || local.y < 0 || local.x > w || local.y > h) return;
    const views = childViews.get(hit.id);
    const target =
        preview.entry && preview.version && views
            ? dropTarget(preview.entry, views, { frame: true }, local)
            : undefined;
    return {
        origin: { x, y },
        point,
        target,
        frame: frame.name,
        frameId: id,
        layerId: hit.id,
        projectId: hit.source.vite,
    };
}
