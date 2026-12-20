export type Framework = 'vue' | 'react';

export type Capabilities = Readonly<{
    framework: Framework;
    sourceEdits: boolean;
    slots: boolean;
    impact: boolean;
}>;

export interface PreviewAdapter {
    capabilities: Capabilities;
    mode: 'development' | 'production';
    entry(input: {
        path: string;
        component: string;
        style?: string;
        setup?: string;
        boot: string;
        source: string;
    }): string;
}

export const vue = { framework: 'vue', sourceEdits: true, slots: true, impact: true } as const;
export const react = { framework: 'react', sourceEdits: true, slots: true, impact: true } as const;

export function capabilities(path: string): Capabilities | undefined {
    if (/\.[jt]sx$/.test(path)) {
        return react;
    }

    if (path.endsWith('.vue')) {
        return vue;
    }
}

export function isReact(path: string): boolean {
    return capabilities(path)?.framework === 'react';
}
