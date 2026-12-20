import type { Component } from 'vue';

export interface MenuAction {
    label: string;
    icon: Component;
    run: () => void;
    key?: string;
    group?: string;
    detail?: string;
    color?: string;
    disabled?: boolean;
    danger?: boolean;
}

export function shortcut(key: string): string {
    return /Mac|iPhone|iPad/.test(navigator.platform)
        ? key
        : key.replace('⌘', 'Ctrl+').replace('⌥', 'Alt+').replace('⇧', 'Shift+');
}
