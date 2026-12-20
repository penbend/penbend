import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
    publicDir: 'public',
    experimental: {
        renderBuiltUrl(filename, { type }) {
            if (type === 'public' && filename.startsWith('photos/')) return '/' + filename;
        },
    },
    plugins: [vue(), tailwind()],
});
