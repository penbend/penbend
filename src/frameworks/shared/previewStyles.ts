import { isAbsolute } from 'node:path';

import postcss from 'postcss';

import { packagesOf } from './filters.ts';
import { declaredTokens } from './importedCss.ts';
import { previewTheme } from './previewTheme.ts';
import { fileAt, linkedSource, type Project, sourcePath } from './project.ts';
import { canPreview } from './scan.ts';
import { markStyles } from './styleSources.ts';
import { tokenUsage } from './theme.ts';

import type { StyleSource } from '../../core/styleSource.ts';
import type { Plugin } from 'vite';

interface StyleInputs {
    project: Project;
    style?: string;
    styleText?: string;
    // The names of the tokens that the project itself declares.
    tokens: Set<string>;
    virtual?: ReadonlyMap<string, string>;
    sourceOf: (file: string) => string | Promise<string>;
    // An earlier build compiled this file, and it has no styles of its own.
    stored: (id: string) => boolean;
}

interface PreviewStyles {
    plugin: Plugin;
    references: Map<string, string>;
    sources: StyleSource[];
    analyze: (sheet: string) => ReturnType<typeof previewTheme>;
    // Mark the stylesheet of the project before another thread compiles it.
    markSheet: (code: string) => { code: string; sources: StyleSource[] };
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
        transform: {
            filter: { id: { include: /\.(css|vue)$/, exclude: packagesOf(project.root) } },
            async handler(code, id): Promise<string | undefined> {
                if (! isAbsolute(id) || ! /\.(css|vue)$/.test(id) || inputs.stored(id)) {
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
        },
    };

    function markSheet(code: string): { code: string; sources: StyleSource[] } {
        const sources: StyleSource[] = [];

        try {
            return { code: markStyles(project.css!, styleText!, code, sources) ?? code, sources };
        } catch {
            // An untraceable stylesheet must still render normally.
            return { code, sources: [] };
        }
    }

    function analyze(sheet: string): ReturnType<typeof previewTheme> {
        const compiled = postcss.parse(sheet);
        // The files arrive in another order in each build.
        const files = new Map(
            Array.from(references).sort(([first], [second]) => first.localeCompare(second)),
        );
        const tokens = styleSources.filter((source) => source.property.startsWith('--'));

        if (tokens.length) {
            const uses = tokenUsage(compiled, files);

            for (const token of tokens) {
                token.uses = uses[token.property] ?? [];
            }
        }

        // The code of the project can also load a stylesheet itself.
        const loaded = [...files].filter(([path]) => /\.css$/.test(path)).map(([, text]) => text);
        const own = new Set([...inputs.tokens, ...declaredTokens(loaded.join('\n'))]);

        return previewTheme(compiled, files, own, project.css, styleText);
    }

    return { plugin, references, sources: styleSources, analyze, markSheet };
}
