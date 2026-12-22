import { type App, type VNode } from 'vue';
import { createI18n } from 'vue-i18n';

import en from './src/editor/locales/en';

interface PreviewContext {
    path: string;
    wrap?: (render: () => VNode) => VNode;
}

async function setup(app: App, context: PreviewContext): Promise<void> {
    // Controls do not need the example, which contains the full editor.
    if (
        import.meta.env.PENBEND_PATH.startsWith('src/editor/') &&
        ! import.meta.env.PENBEND_PATH.startsWith('src/editor/controls/')
    ) {
        const { previewEditor } = await import('./src/editor/preview/example');
        previewEditor(app, context, context.path.slice('src/editor/'.length));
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
