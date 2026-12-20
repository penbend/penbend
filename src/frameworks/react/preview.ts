import { type PreviewAdapter, react } from '../adapter.ts';
import { reactComponent } from './inspect.ts';

export const reactPreview: PreviewAdapter = {
    capabilities: react,
    // The JSX transform must match the runtime bundled for the sandbox.
    mode: 'production',
    entry({ component, style, boot, source }) {
        const exported = reactComponent(source);
        if (! exported) throw Error('Use a default export or a single named React component.');
        return [
            'import {createElement} from "react"',
            'import {createRoot} from "react-dom/client"',
            style ? 'import ' + JSON.stringify(style) : '',
            'import {' + exported.name + ' as Component} from ' + JSON.stringify(component),
            boot,
            'window.mountReact(Component,createElement,createRoot,' + JSON.stringify(exported.fields) + ')',
        ].join('\n');
    },
};
