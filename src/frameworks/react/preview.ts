import { type PreviewAdapter, react } from '../adapter.ts';
import { reactComponent } from './inspect.ts';

export const reactPreview: PreviewAdapter = {
    capabilities: react,
    // The JSX transform must match the runtime bundled for the sandbox.
    mode: 'production',
    entry({ component, style, setup, start, path, boot, source }): string {
        const exported = reactComponent(source);

        if (! exported) {
            throw new Error('Use a default export or a single named React component.');
        }

        return [
            'import * as React from "react"',
            'import {createRoot} from "react-dom/client"',
            style ? 'import ' + JSON.stringify(style) : '',
            'import {' + exported.name + ' as Component} from ' + JSON.stringify(component),
            setup ? 'import configurePreview from ' + JSON.stringify(setup) : '',
            boot,
            'window.mountReact(Component,React,createRoot,' +
                JSON.stringify(exported.fields) +
                ',' +
                (setup ? 'configurePreview' : 'undefined') +
                ',' +
                JSON.stringify(path) +
                ',' +
                start +
                ')',
        ].join('\n');
    },
};
