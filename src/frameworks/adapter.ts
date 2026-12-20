export type Framework = 'vue' | 'react'
export type Capabilities = Readonly<{
    framework: Framework
    sourceEdits: boolean
    slots: boolean
    impact: boolean
}>

export interface PreviewAdapter {
    capabilities: Capabilities
    mode: 'development' | 'production'
    entry(input: { path: string; component: string; style?: string; setup?: string; boot: string; source: string }): string
}

export const vue = { framework: 'vue', sourceEdits: true, slots: true, impact: true } as const;
export const react = { framework: 'react', sourceEdits: false, slots: false, impact: false } as const;

export function capabilities(path: string) {
    if (/\.[jt]sx$/.test(path)) return react;
    if (path.endsWith('.vue')) return vue;
}
export const isReact = (path: string) => capabilities(path)?.framework === 'react';
