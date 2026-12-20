import { createApp, h, ref, type VNode } from 'vue';
import { createI18n } from 'vue-i18n';

import { createDocument } from 'penbend/core';
import { Editor, type EditorHost, en, fileKey } from 'penbend/editor';
import { Button } from 'penbend/ui';
import 'penbend/ui/styles/editor.css';

const canvas = createDocument().canvases[0];
const opened = ref(false);
const host: EditorHost = {
    file: { id: canvas.id, name: canvas.name },
    store: localStorage,
    revision: ref(0),
    status: ref('Saved'),
    error: ref(''),
    retry: () => location.reload(),
    saveCopy: () => {
        throw new Error('Saving copies is unavailable in the test host.');
    },
    leave: () => {
        opened.value = false;
    },
};

function openEditor(): void {
    opened.value = true;
}

function render(): VNode {
    if (opened.value) {
        return h(Editor);
    }

    return h(Button, { onClick: openEditor }, () => canvas.name);
}

const app = createApp(render);
app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }));
app.provide(fileKey, host);
app.mount('#editor');
