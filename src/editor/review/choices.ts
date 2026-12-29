import { textName } from '../../core/directText';
import { themeKey } from '../../core/model';
import { projectTheme, type Theme } from '../../core/theme';
import { classField } from '../../core/utilities';
import { type NestedValues, patchEntry, targets } from '../../frameworks/shared/nested';
import { newFonts } from '../fonts/project';
import { fileKey, keyFor, previewFor, previews } from '../preview/session';

import type { Layer } from '../../core/model';
import type { Step } from '../../frameworks/shared/structure';

interface Choice {
    id: string;
    operation?: Step['kind'];
    name: string;
    value: string;
}

export interface ReviewChoices {
    items: Choice[];
    edits: NestedValues;
    checked: number[];
    count: number;
    partial: boolean;
}

export function choices(layer: Layer, excluded: string[] = []): ReviewChoices {
    const source = layer.source!;
    const base = previews.get(keyFor(source));
    const entry = previewFor(source)?.entry;
    const items: Choice[] = [];
    const edits: NestedValues = {};
    const checked: number[] = [];
    const steps = source.structure?.steps ?? [];

    if (entry && base?.entry) {
        const sites = targets(entry);
        const original = targets(base.entry);

        steps.forEach((step, index) => {
            const id = 'step:' + index;
            const site =
                sites.find((item) => item.id === step.id) ??
                original.find((item) => item.id === step.id);
            let name = site?.name ?? step.id;
            let operation = step.kind;

            if ('path' in step) {
                name = step.path.split('/').at(-1)!;
            } else if (step.kind === 'insert') {
                name = step.tag;
            } else if (step.kind === 'defaults') {
                name = Object.keys(step.changes).join(', ');
            } else if (step.kind === 'image') {
                name = step.image.split('/').at(-1)!;
                operation = step.placement === 'replace' ? 'swap' : 'insert';
            }

            items.push({ id, name, operation, value: '' });

            if (! excluded.includes(id)) {
                checked.push(index);
            }
        });

        for (const site of sites) {
            for (const [key, value] of Object.entries(source.nested?.[site.id] ?? {})) {
                const patch = patchEntry(entry, { [site.id]: { [key]: value } });

                if (! patch.changes.length) {
                    continue;
                }

                const id = site.id + '.' + key;
                const utility = classField(entry, site, key);
                const text = site.texts?.find((item) => item.key === key.split(':')[0]);
                const label = text ? textName(text, !! site.element) : (utility?.label ?? key);
                const name = site.name + ' · ' + label;
                items.push({ id, name, value: utility ? String(value) : JSON.stringify(value) });

                if (! excluded.includes(id)) {
                    (edits[site.id] ??= {})[key] = value;
                }
            }
        }
    }

    const count = items.filter((item) => ! excluded.includes(item.id)).length;

    return { items, edits, checked, count, partial: checked.length !== steps.length };
}

export function themeFor(project?: string): Theme | undefined {
    const active = [...previews.values()].filter((preview) => themeKey(preview.source) === project);

    return projectTheme(active).theme;
}

// Linked widths and alternative drafts share one destination. Only one can be applied.
export function reviewCount(
    drafts: Layer[],
    selected: string,
    linked: string | undefined,
    theme?: Theme,
): number {
    const files = new Map<string, Layer>();
    const fonts = new Set<string>();
    let count = 0;

    for (const layer of drafts) {
        const path = fileKey(layer.source!);

        if (! files.has(path) || layer.id === selected || (linked && layer.linked === linked)) {
            files.set(path, layer);
        }
    }

    for (const layer of files.values()) {
        try {
            const { count: changes, edits } = choices(layer);
            count += changes;

            if (theme) {
                newFonts({ ...layer.source!, nested: edits }).forEach((name) => fonts.add(name));
            }
        } catch {
            // The dialog explains why an outdated draft cannot be applied.
        }
    }

    return count + Number(fonts.size > 0);
}
