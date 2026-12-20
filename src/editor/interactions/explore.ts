import {
    cloneTree,
    copy,
    forExport,
    type Instance,
    type Layer,
    node,
    type Page,
    placePreview,
} from '../../core/model.ts';
import { previewEdits } from '../../core/utilities.ts';
import { patchEntry } from '../../frameworks/vue/nested.ts';
import { keyFor, previewFor, previews } from '../preview/session.ts';

export function alternatives(page: Page, layer: Layer) {
    if (! layer.source) return [];
    const key = keyFor(layer.source);
    return forExport(page).nodes.filter((n) => ! n.parent && n.source && keyFor(n.source) === key);
}

export function explore(page: Page, id: string, label: string) {
    const original = node(page, id);
    if (! original?.source || original.parent) throw Error('Select a top-level Vue preview.');
    const name = label.trim();
    if (! name || name.length > 60) throw Error('Use a name between 1 and 60 characters.');
    if (alternatives(page, original).some((n) => n.name.toLowerCase() === name.toLowerCase()))
        throw Error('Choose a different name for this exploration.');
    const view = cloneTree(page, id, original.w + 56, 0);
    view.name = name;
    placePreview(page, view);
    return view;
}

export function resolveDraft(source: Instance, baseline = false) {
    const preview = baseline ? previews.get(keyFor(source)) : previewFor(source);
    if (! preview) throw Error('Reconnect the preview or check the template draft on the canvas.');
    if (baseline) return { doc: preview.document, values: {}, overrides: undefined };
    const edits = copy(source.nested ?? {});
    if (Object.keys(edits).length) {
        if (! preview.entry) throw Error('The original template is unavailable.');
        patchEntry(preview.entry, edits);
    }
    return {
        doc: preview.document,
        values: copy(source.values),
        ...(source.slots ? { slots: copy(source.slots) } : {}),
        overrides: previewEdits(preview.entry, edits),
    };
}
