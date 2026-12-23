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
import { patchEntry } from '../../frameworks/shared/nested.ts';
import { keyFor, previewFor, previews } from '../preview/session.ts';

const EXPLORATION_GAP = 56;
const MAX_NAME_LENGTH = 60;

interface DraftPreview {
    doc: string;
    values: Instance['values'];
    slots?: Instance['slots'];
    address?: string;
    overrides?: ReturnType<typeof previewEdits>;
}

export function alternatives(page: Page, layer: Layer): Layer[] {
    if (! layer.source) {
        return [];
    }

    const sourceKey = keyFor(layer.source);

    return forExport(page).nodes.filter((candidate) => {
        if (candidate.parent || ! candidate.source) {
            return false;
        }

        return keyFor(candidate.source) === sourceKey;
    });
}

export function createExploration(page: Page, layerId: string, label: string): Layer {
    const originalLayer = node(page, layerId);

    if (! originalLayer?.source || originalLayer.parent) {
        throw new Error('Select a top-level preview.');
    }

    const name = label.trim();

    if (! name || name.length > MAX_NAME_LENGTH) {
        throw new Error('Use a name between 1 and 60 characters.');
    }

    const existingExplorations = alternatives(page, originalLayer);
    const nameAlreadyExists = existingExplorations.some((exploration) => {
        return exploration.name.toLowerCase() === name.toLowerCase();
    });

    if (nameAlreadyExists) {
        throw new Error('Choose a different name for this exploration.');
    }

    const horizontalOffset = originalLayer.w + EXPLORATION_GAP;
    const exploration = cloneTree(page, layerId, horizontalOffset, 0);

    exploration.name = name;
    placePreview(page, exploration);

    return exploration;
}

export function resolveDraft(source: Instance, baseline = false): DraftPreview {
    const preview = baseline ? previews.get(keyFor(source)) : previewFor(source);

    if (! preview) {
        throw new Error('Reconnect the preview or check the template draft on the canvas.');
    }

    const page = source.address ? { address: source.address } : {};

    if (baseline) {
        return { doc: preview.document, values: {}, overrides: undefined, ...page };
    }

    const edits = copy(source.nested ?? {});

    if (Object.keys(edits).length) {
        if (! preview.entry) {
            throw new Error('The original template is unavailable.');
        }

        patchEntry(preview.entry, edits);
    }

    return {
        doc: preview.document,
        values: copy(source.values),
        ...(source.slots ? { slots: copy(source.slots) } : {}),
        overrides: previewEdits(preview.entry, edits),
        ...page,
    };
}

// Preserve the original import for hosts using the package subpath.
export { createExploration as explore };
