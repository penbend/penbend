import type { Layer, Page } from './model.ts';

export const metrics = {
    size: 'Font size',
    lineHeight: 'Line height',
    padding: 'Padding',
    gap: 'Gap',
    radius: 'Radius',
} as const;
export type MetricKey = keyof typeof metrics
export type Links = Partial<Record<MetricKey, string>>
export const keys = Object.keys(metrics) as MetricKey[];
export const compatible = (key: MetricKey, name: string) => {
    if (! /^[a-z][a-z0-9-]{0,80}$/i.test(name)) return false;
    if (key === 'size') return /^(text|font-size|type)-/.test(name);
    if (key === 'lineHeight') return /^(leading|line-height)-/.test(name);
    if (key === 'radius') return /^(border-)?radius-/.test(name);
    return /^(space|spacing|padding|gap)-/.test(name);
};
export function metricVars(page: Page) {
    return Object.fromEntries(
        Object.entries(page.metrics ?? {})
            .filter(([name, v]) => keys.some((k) => compatible(k, name)) && Number.isFinite(v))
            .map(([k, v]) => ['--ui-' + k, v + 'px']),
    );
}
export function updateMetric(page: Page, name: string, value: number) {
    if (! Number.isFinite(value) || value < 0 || value > 9999 || ! keys.some((k) => compatible(k, name)))
        return;
    const values = (page.metrics ??= {});
    values[name] = value;
    for (const n of page.nodes) {
        for (const key of keys) if (n.metricLinks?.[key] === name) n[key] = value;
    }
}
export function bindMetric(page: Page, n: Layer, key: MetricKey, name: string, value?: number) {
    if (! name) {
        if (n.metricLinks) delete n.metricLinks[key];
        return;
    }
    if (! compatible(key, name)) return;
    const px = page.metrics?.[name] ?? value;
    if (px == null || ! Number.isFinite(px) || px < 0 || px > 9999) return
    ;(page.metrics ??= {})[name] = px
    ;(n.metricLinks ??= {})[key] = name;
    n[key] = px;
}
export function detachEdits(page: Page) {
    for (const n of page.nodes) {
        if (! n.metricLinks) continue;
        for (const key of keys) {
            const name = n.metricLinks[key];
            if (
                name &&
                (page.metrics?.[name] !== n[key] ||
                    (key === 'padding' && n.insets) ||
                    (key === 'radius' && n.corners))
            )
                delete n.metricLinks[key];
        }
    }
}
export function applyMetrics(page: Page, n: Layer, style: Record<string, string>) {
    if (! n.metricLinks) return;
    const names = {
        padding: 'padding',
        radius: 'border-radius',
        size: 'font-size',
        lineHeight: 'line-height',
        gap: 'gap',
    };
    for (const key of keys) {
        const name = n.metricLinks[key];
        if (! name || ! compatible(key, name) || n[key] !== page.metrics?.[name]) continue;
        const property = names[key];
        const ref = 'var(--ui-' + name + ')';
        if (key === 'gap' && n.layout === 'grid' && n.rowGap != null) style.gap = n.rowGap + 'px ' + ref;
        else if (style[property] === n[key] + 'px') style[property] = ref;
    }
}
