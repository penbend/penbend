import { resolve } from 'node:path';

import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

import { previewSource } from './engine/source.ts';

export default defineConfig({
    publicDir: 'public',
    experimental: {
        renderBuiltUrl(filename, { type }) {
            if (type === 'public' && filename.startsWith('photos/')) return '/' + filename;
        },
    },
    plugins: [
        {
            name: 'example-preview',
            enforce: 'pre',
            transform(code, id) {
                if (id === resolve('example/Discover.vue')) return previewSource(code);
            },
        },
        vue(),
        tailwind(),
    ],
});
