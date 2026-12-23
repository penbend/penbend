import type { EntrySource } from '../frameworks/shared/nested.ts';
import type { TextHit } from './directText.ts';
import type { ElementStyle } from './elementStyle.ts';
import type { Box, Instance, PropValue } from './model.ts';
import type { StyleSource } from './styleSource.ts';
import type { Theme } from './theme.ts';
import type { Utility } from './utilities.ts';

export interface Field {
    key: string;
    kind: 'string' | 'boolean' | 'number';
    options?: string[];
    initial?: PropValue;
    required: boolean;
}

export interface Preview {
    fontStyles?: string;
    styleSources?: StyleSource[];
    dependencies?: string[];
    watched?: [string, string][];
    // The file that starts the application around this component.
    start?: string;
    // The sample answers of the project, by the name of their request.
    answers?: Record<string, unknown>;
    diagnostics?: { aliases: string[]; plugins: string[]; tailwind: boolean };
    theme?: Theme;
    writable?: boolean;
    version?: string;
    entry?: EntrySource;
    document: string;
    source: Instance;
    isPage: boolean;
    colors?: Record<string, string>;
}

export interface ChildView extends Box {
    classLabel?: string;
    repeated?: boolean;
    slotLabel?: string;
    parentId?: string;
    level: number;
    // The position in the code.
    start: number;
    slot?: string;
    texts: TextHit[];
    element?: {
        tag?: string;
        floating?: boolean;
        spacing?: number;
        utilities?: Utility[];
        classStyles?: string[];
        style: ElementStyle;
        links: ElementStyle;
        depth: number;
        label: string;
        // The layer shows a text that only the code can change.
        fixedText?: boolean;
    };
    componentPath?: string;
    importName?: string;
    id: string;
    name: string;
    line: number;
    fields: Field[];
    locked: string[];
}
