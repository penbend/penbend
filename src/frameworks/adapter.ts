import { styleKeys } from '../core/elementStyle.ts';

// Both hosts load the sandbox as raw JavaScript. Supply the same measurement
// contract that the editor uses to read the resulting messages.
export function sandboxBoot(shared: string, renderer: string): string {
    return (
        '(function(measuredProperties) {\n' +
        shared +
        '\n})(' +
        JSON.stringify(styleKeys) +
        ');\n' +
        renderer
    );
}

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
        start?: string;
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
