import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

import { reactSandbox } from '../src/frameworks/react/sandboxPlugin.ts';

// Compile the editor without the home screen and the local server. The browser tests answer its requests.
export default defineConfig({
    publicDir: false,
    base: '/build/',
    build: {
        outDir: 'output/editor',
        manifest: 'manifest.json',
        rolldownOptions: { input: 'tests/fixtures/editor.ts' },
    },
    plugins: [reactSandbox(), vue(), tailwind()],
});
