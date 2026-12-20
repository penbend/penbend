import type { Layer, Page } from './model.ts';

export const metrics = {
    size: 'Font size',
    lineHeight: 'Line height',
    padding: 'Padding',
    gap: 'Gap',
    radius: 'Radius',
} as const;

export type MetricKey = keyof typeof metrics;

export type Links = Partial<Record<MetricKey, string>>;

export const keys = Object.keys(metrics) as MetricKey[];

export function compatible(key: MetricKey, name: string): boolean {
    if (! /^[a-z][a-z0-9-]{0,80}$/i.test(name)) {
        return false;
    }

    if (key === 'size') {
        return /^(text|font-size|type)-/.test(name);
    }

    if (key === 'lineHeight') {
        return /^(leading|line-height)-/.test(name);
    }

    if (key === 'radius') {
        return /^(border-)?radius-/.test(name);
    }

    return /^(space|spacing|padding|gap)-/.test(name);
}

export function metricVars(page: Page): { [k: string]: string } {
    return Object.fromEntries(
        Object.entries(page.metrics ?? {})
            .filter(
                ([name, value]) =>
                    keys.some((property) => compatible(property, name)) && Number.isFinite(value),
            )
            .map(([key, value]) => ['--ui-' + key, value + 'px']),
    );
}

export function updateMetric(page: Page, name: string, value: number): void {
    if (
        ! Number.isFinite(value) ||
        value < 0 ||
        value > 9999 ||
        ! keys.some((property) => compatible(property, name))
    ) {
        return;
    }

    page.metrics ??= {};
    page.metrics[name] = value;

    for (const layer of page.nodes) {
        for (const key of keys) {
            if (layer.metricLinks?.[key] === name) {
                layer[key] = value;
            }
        }
    }
}

export function bindMetric(
    page: Page,
    layer: Layer,
    key: MetricKey,
    name: string,
    value?: number,
): void {
    if (! name) {
        if (layer.metricLinks) {
            delete layer.metricLinks[key];
        }

        return;
    }

    if (! compatible(key, name)) {
        return;
    }

    const px = page.metrics?.[name] ?? value;

    if (px == null || ! Number.isFinite(px) || px < 0 || px > 9999) {
        return;
    }

    (page.metrics ??= {})[name] = px;
    (layer.metricLinks ??= {})[key] = name;
    layer[key] = px;
}

export function detachEdits(page: Page): void {
    for (const layer of page.nodes) {
        if (! layer.metricLinks) {
            continue;
        }

        for (const key of keys) {
            const name = layer.metricLinks[key];

            if (
                name &&
                (page.metrics?.[name] !== layer[key] ||
                    (key === 'padding' && layer.insets) ||
                    (key === 'radius' && layer.corners))
            ) {
                delete layer.metricLinks[key];
            }
        }
    }
}

export function applyMetrics(page: Page, layer: Layer, style: Record<string, string>): void {
    if (! layer.metricLinks) {
        return;
    }

    const names = {
        padding: 'padding',
        radius: 'border-radius',
        size: 'font-size',
        lineHeight: 'line-height',
        gap: 'gap',
    };

    for (const key of keys) {
        const name = layer.metricLinks[key];

        if (! name || ! compatible(key, name) || layer[key] !== page.metrics?.[name]) {
            continue;
        }

        const property = names[key];
        const ref = 'var(--ui-' + name + ')';

        if (key === 'gap' && layer.layout === 'grid' && layer.rowGap != null) {
            style.gap = layer.rowGap + 'px ' + ref;
        } else if (style[property] === layer[key] + 'px') {
            style[property] = ref;
        }
    }
}
