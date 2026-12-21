import { createApp } from 'vue';
import { createI18n } from 'vue-i18n';

import en from '../locales/en';
import App from './App.vue';
import './app.css';

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } });

createApp(App).use(i18n).mount('#editor');
