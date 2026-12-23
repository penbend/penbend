import { createApp, h, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import { Editor, en } from '../../src/editor/index.ts';

import '../../src/editor/local/app.css';

const key = ref(0);
const app = createApp(() => h(Editor, { key: key.value, onReopen: () => key.value++ }));

app.use(createI18n({ legacy: false, locale: 'en', messages: { en } })).mount('#editor');
