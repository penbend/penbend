import type { Component } from 'vue';

export type MenuAction = {
    label: string
    icon: Component
    run: () => void
    key?: string
    group?: string
    detail?: string
    color?: string
    disabled?: boolean
    danger?: boolean
}


export const shortcut = (key: string) =>
    /Mac|iPhone|iPad/.test(navigator.platform) ? key : key.replace('⌘', 'Ctrl+').replace('⌥', 'Alt+').replace('⇧', 'Shift+');
