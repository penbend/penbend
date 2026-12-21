import { isAbsolute } from 'node:path';

import postcss from 'postcss';

import { previewTheme } from './previewTheme.ts';
import { fileAt, linkedSource, type Project, sourcePath } from './project.ts';
import { canPreview } from './scan.ts';
import { markStyles } from './styleSources.ts';
import { verifyUtilities } from './tailwind.ts';
import { tokenUsage } from './theme.ts';

import type { StyleSource } from '../../core/styleSource.ts';
import type { EntrySource } from './nested.ts';
import type { Plugin } from 'vite';

interface StyleInputs {
    project: Project;
    style?: string;
    styleText?: string;
    virtual?: ReadonlyMap<string, string>;
    sourceOf: (file: string) => string | Promise<string>;
}

interface PreviewStyles {
    plugin: Plugin;
    references: Map<string, string>;
    sources: StyleSource[];
    analyze: (
        sheet: string,
        original: EntrySource | undefined,
        requested: Map<string, string>,
    ) => ReturnType<typeof previewTheme>;
}

export function previewStyles(inputs: StyleInputs): PreviewStyles {
    const { project, style, styleText, virtual, sourceOf } = inputs;
    const styleSources: StyleSource[] = [];
    const references = new Map<string, string>();

    if (project.css && styleText) {
        references.set(project.css, styleText);
    }

    const plugin: Plugin = {
        name: 'penbend-style-sources',
        enforce: 'pre',
        async transform(code, id): Promise<string | undefined> {
            if (! isAbsolute(id) || ! /\.(css|vue)$/.test(id)) {
                return;
            }

            const local = sourcePath(project, id);

            if (! canPreview(local) || linkedSource(project, local)) {
                return;
            }

            try {
                const file = virtual?.has(id) ? id : await fileAt(project.root, local);
                const raw = file === style ? styleText! : await sourceOf(file);

                if (local.endsWith('.css')) {
                    references.set(local, raw);
                }

                return markStyles(local, raw, code, styleSources);
            } catch {
                // An untraceable stylesheet must still render normally.
                return;
            }
        },
    };

    function analyze(
        sheet: string,
        original: EntrySource | undefined,
        requested: Map<string, string>,
    ): ReturnType<typeof previewTheme> {
        const compiled = postcss.parse(sheet);

        if (original) {
            verifyUtilities(compiled, original, requested);
        }

        const tokens = styleSources.filter((source) => source.property.startsWith('--'));

        if (tokens.length) {
            const uses = tokenUsage(compiled, references);

            for (const token of tokens) {
                token.uses = uses[token.property] ?? [];
            }
        }

        return previewTheme(compiled, references, project.css, styleText);
    }

    return { plugin, references, sources: styleSources, analyze };
}
