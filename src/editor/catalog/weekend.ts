import { catalogFile } from '../../frameworks/shared/scan';

const assets = import.meta.glob('../../../examples/vue/weekend/**/*.{vue,css}', {
    query: '?raw',
    import: 'default',
    eager: true,
}) as Record<string, string>;
export const weekendSources = new Map(
    Object.entries(assets).map(([k, v]) => [k.split('/examples/vue/')[1], v]),
);
export const weekendEntries = Array.from(weekendSources, ([path, text]) => catalogFile(path, text));
