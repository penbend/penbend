import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

import { reactSandbox } from './src/frameworks/react/sandboxPlugin.ts';

export default defineConfig({
    publicDir: 'public',
    experimental: {
        renderBuiltUrl(filename, { type }) {
            if (type === 'public' && filename.startsWith('photos/')) return '/' + filename;
        },
    },
    plugins: [reactSandbox(), vue(), tailwind()],
});
