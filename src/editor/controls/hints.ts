import type { InjectionKey } from 'vue';

// Hints shows the tooltips of everything inside it, so the browser must not show them too.
export const hintKey: InjectionKey<boolean> = Symbol('hints');
