import { type App, h, type VNode } from 'vue';
import { createI18n } from 'vue-i18n';

import { editorSnapshot } from './src/app/editorSnapshot';
import { canvasSnapshot } from './src/core/canvasFiles';
import en from './src/editor/locales/en';

interface PreviewContext {
    path: string;
    wrap?: (render: () => VNode) => VNode;
}

function setup(app: App, context: PreviewContext): void {
    if (context.path === 'src/editor/Editor.vue') {
        app.provide(canvasSnapshot, editorSnapshot());
        context.wrap = (render) => h('div', { id: 'editor' }, [render()]);
    }

    app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }));
    document.body.style.colorScheme = 'dark';
    document.body.style.color = 'var(--color-ink)';
}

export default Object.assign(setup, {
    choices: {
        Button: {
            variant: ['primary', 'secondary', 'ghost', 'link'],
            size: ['sm', 'md', 'lg'],
            align: ['start', 'center'],
            type: ['button', 'submit', 'reset'],
        },
        TextField: {
            type: ['text', 'email', 'password', 'search', 'tel', 'url'],
            size: ['md', 'lg'],
        },
        ToolButton: { variant: ['primary', 'item', 'icon'] },
    },
});
