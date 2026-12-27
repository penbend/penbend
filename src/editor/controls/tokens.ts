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

// The tokens for the fields of one element. A field asks for them with the name of its style.
export interface FieldTokens {
    own: (property: string) => TokenChoice[];
    more: (property: string) => TokenChoice[];
    link: (property: string) => string | undefined;
    choose: (property: string, value: string) => void;
    preview: (property: string, value?: string) => void;
}

export const fieldTokens: InjectionKey<FieldTokens> = Symbol('fieldTokens');
