import { type PreviewAdapter, vue } from '../adapter.ts';

export const vuePreview: PreviewAdapter = {
    capabilities: vue,
    // Preserve runtime prop metadata for type-only defineProps.
    mode: 'development',
    entry({ component, style, setup, start, boot, path }): string {
        return [
            'import * as Vue from "vue"',
            style ? 'import ' + JSON.stringify(style) : '',
            'import Component from ' + JSON.stringify(component),
            'window.$canvasEnv=import.meta.env;',
            boot,
            setup ? 'import configurePreview from ' + JSON.stringify(setup) : '',
            'mountPreview(()=>Component,"",' +
                (setup ? 'configurePreview' : 'undefined') +
                ', ' +
                JSON.stringify(path) +
                ',' +
                start +
                ')',
        ].join('\n');
    },
};
