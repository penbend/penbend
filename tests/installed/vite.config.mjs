import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { reactSandbox } from 'penbend/react-sandbox';

export default {
    plugins: [reactSandbox(), vue(), tailwind()],
};
