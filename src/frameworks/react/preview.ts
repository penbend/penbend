import { type PreviewAdapter, react } from '../adapter.ts';
import { reactComponents } from './inspect.ts';

export const reactPreview: PreviewAdapter = {
    capabilities: react,
    // The JSX transform must match the runtime bundled for the sandbox.
    mode: 'production',
    entry({ component, style, setup, start, path, boot, source }): string {
        const inputs = reactComponents(source).map(({ name, fields }) => [name, fields]);

        if (! inputs.length) {
            throw new Error('This file exports no React component.');
        }

        return [
            'import * as React from "react"',
            'import {createRoot} from "react-dom/client"',
            style ? 'import ' + JSON.stringify(style) : '',
            'import * as module from ' + JSON.stringify(component),
            setup ? 'import configurePreview from ' + JSON.stringify(setup) : '',
            boot,
            'window.mountReact(module,' +
                JSON.stringify(inputs) +
                ',React,createRoot,' +
                (setup ? 'configurePreview' : 'undefined') +
                ',' +
                JSON.stringify(path) +
                ',' +
                start +
                ')',
        ].join('\n');
    },
};
