import type { ComputedRef, InjectionKey } from 'vue';

export interface TokenChoice {
    name: string;
    // The text that a style gets, such as var(--radius-card).
    value: string;
    // What the token gives now, such as 12px.
    shown: string;
    color?: string;
}

// The colors that Tailwind adds. A search finds them, but they are not a part of the project.
export const tailwindColors: InjectionKey<ComputedRef<Record<string, string>>> =
    Symbol('tailwindColors');
