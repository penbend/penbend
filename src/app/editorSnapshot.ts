import { type CanvasSnapshot, historyKey, indexKey } from '../core/canvasFiles';
import { add, empty, history, type Layer } from '../core/model';

// Keep the editor's own preview finite. Only native canvas layers go in this document.
export function editorSnapshot(): CanvasSnapshot {
    const page = empty();
    page.tokens = { surface: '#fff2d6', ink: '#123d42', accent: '#ff592e', subtle: '#f5bc4f' };
    const poster = add(page, 'frame', 0, 0);
    Object.assign(poster, { name: 'Porto', w: 440, h: 560, fill: 'var(--surface)' });
    function shape(kind: Layer['kind'], name: string, x: number, y: number, w: number, h: number, fill: string) {
        const layer = add(page, kind, x, y, poster.id);
        Object.assign(layer, { name, w, h, fill });
        return layer;
    }
    function label(name: string, text: string, x: number, y: number, w: number, size: number) {
        const layer = shape('text', name, x, y, w, Math.ceil(size * 1.2), 'var(--ink)');
        Object.assign(layer, { text, weight: 700, size, spacing: 1.6 });
        return layer;
    }

    label('Series', 'WEEKEND   /   PORTUGAL', 28, 27, 290, 12);
    label('Edition', 'Nº  02', 367, 27, 60, 12);
    shape('rect', 'Rule', 28, 56, 384, 2, 'var(--ink)');
    const title = label('City', 'Porto', 21, 54, 390, 122);
    Object.assign(title, { font: 'Georgia', spacing: - 7, weight: 400 });
    shape('circle', 'Sun', 222, 203, 164, 164, 'var(--accent)');
    shape('rect', 'Bridge', 28, 302, 384, 118, 'var(--ink)');
    for (let i = 0; i < 3; i ++) {
        const arch = shape('rect', 'Arch ' + (i + 1), 46 + i * 122, 325, 104, 95, 'var(--surface)');
        arch.corners = [52, 52, 0, 0];
    }
    for (let i = 0; i < 5; i ++)
        shape('rect', 'River ' + (i + 1), 28, 428 + i * 13, 384, 9 - i, 'var(--ink)');
    label('Location', 'DOURO RIVER', 28, 514, 190, 12);
    label('Coordinates', '41.15° N   8.61° W', 281, 514, 150, 12);

    const data = new Map([
        [indexKey, JSON.stringify({ active: 'playground', items: [{ id: 'playground', name: 'Travel posters' }] })],
        [historyKey('playground'), JSON.stringify({ ...history(), current: page })],
    ]);
    return {
        selected: title.id,
        store: {
            getItem: (key) => data.get(key) ?? null,
            setItem: (key, value) => data.set(key, value),
        },
    };
}
