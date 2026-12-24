import { fileURLToPath } from 'node:url';

import { build, type Plugin } from 'vite';

// Build the trusted runtime once from Penbend's own dependencies. Project
// modules only execute inside the isolated preview, including for files that a host reads.
export function reactSandbox(): Plugin {
    const id = 'virtual:penbend-react-runtime?raw';

    return {
        name: 'penbend-react-sandbox',
        enforce: 'pre',
        resolveId(name): string | undefined {
            if (name === id) {
                return '\0' + id;
            }
        },
        async load(name): Promise<string | undefined> {
            if (name !== '\0' + id) {
                return;
            }

            const result = await build({
                root: fileURLToPath(new URL('../../../', import.meta.url)),
                configFile: false,
                publicDir: false,
                logLevel: 'silent',
                envFile: false,
                define: { 'process.env.NODE_ENV': '"production"' },
                build: {
                    write: false,
                    lib: {
                        entry: 'src/frameworks/react/sandboxRuntime.js',
                        formats: ['iife'],
                        name: 'PreviewReact',
                    },
                },
            });
            const output = Array.isArray(result) ? result[0] : result;

            if (
                ! ('output' in output) ||
                output.output.length !== 1 ||
                output.output[0].type !== 'chunk'
            ) {
                throw new Error('Could not bundle the React preview runtime.');
            }

            return 'export default ' + JSON.stringify(output.output[0].code);
        },
    };
}
