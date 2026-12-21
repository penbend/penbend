import { type App, type VNode } from 'vue';
import { createI18n } from 'vue-i18n';

import en from './src/editor/locales/en';
import { previewEditor } from './src/editor/preview/example';

interface PreviewContext {
    path: string;
    wrap?: (render: () => VNode) => VNode;
}

function setup(app: App, context: PreviewContext): void {
    const root = 'src/editor/';

    if (context.path.startsWith(root)) {
        previewEditor(app, context, context.path.slice(root.length));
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
