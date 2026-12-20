import { empty, type Page } from './model.ts';

export type DesignDoc = { active: string; canvases: { id: string; name: string; page: Page }[] }

export function createDocument(): DesignDoc {
    // Keep the original internal key so existing history and recovery records work.
    return { active: 'playground', canvases: [{ id: 'playground', name: 'Canvas 1', page: empty() }] };
}

export function reconnectProject(doc: DesignDoc, aliases: string[], id: string) {
    function visit(page: Page) {
        const tokens = page.viteTokens;
        for (const old of aliases) {
            if (tokens?.[old]) {
                tokens[id] = { ...tokens[old], ...tokens[id] };
                delete tokens[old];
            }
        }
        for (const draft of page.definitions ?? []) {
            const old = draft.source?.vite;
            if (old && aliases.includes(old) && draft.id.startsWith('definition-' + old + '-'))
                draft.id = draft.id.replace('definition-' + old + '-', 'definition-' + id + '-');
        }
        for (const layer of [...page.nodes, ...(page.definitions ?? [])]) {
            const source = layer.source;
            if (source?.vite && aliases.includes(source.vite)) source.vite = id;
            for (const step of source?.structure?.steps ?? [])
                if (step.kind === 'component' && step.frame) visit(step.frame);
        }
    }
    for (const canvas of doc.canvases) visit(canvas.page);
}
