import { empty, type Page, themeKey } from './model.ts';

export interface DesignDoc {
    active: string;
    canvases: { id: string; name: string; page: Page }[];
}

export function createDocument(): DesignDoc {
    // Keep the original internal key so existing history and recovery records work.
    return {
        active: 'playground',
        canvases: [{ id: 'playground', name: 'Canvas 1', page: empty() }],
    };
}

export function reconnectProject(document: DesignDoc, aliases: string[], id: string): void {
    function visit(page: Page): void {
        const tokens = page.viteTokens;

        for (const key of Object.keys(tokens ?? {})) {
            const [old, app] = key.split('@');

            if (aliases.includes(old)) {
                const next = themeKey({ vite: id, app });
                tokens![next] = { ...tokens![key], ...tokens![next] };
                delete tokens![key];
            }
        }

        for (const draft of page.definitions ?? []) {
            const old = draft.source?.vite;

            if (old && aliases.includes(old) && draft.id.startsWith('definition-' + old + '-')) {
                draft.id = draft.id.replace('definition-' + old + '-', 'definition-' + id + '-');
            }
        }

        for (const layer of [...page.nodes, ...(page.definitions ?? [])]) {
            const source = layer.source;

            if (source?.vite && aliases.includes(source.vite)) {
                source.vite = id;
            }

            for (const step of source?.structure?.steps ?? []) {
                if (step.kind === 'component' && step.frame) {
                    visit(step.frame);
                }
            }
        }
    }

    for (const canvas of document.canvases) {
        visit(canvas.page);
    }
}
