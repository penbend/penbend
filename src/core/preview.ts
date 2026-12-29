import type { EntrySource } from '../frameworks/shared/nested.ts';
import type { TextHit } from './directText.ts';
import type { ElementStyle } from './elementStyle.ts';
import type { Box, Instance, PropValue } from './model.ts';
import type { StyleSource } from './styleSource.ts';
import type { DesignToken, Theme } from './theme.ts';
import type { Utility } from './utilities.ts';

export interface Field {
    key: string;
    kind: 'string' | 'boolean' | 'number';
    options?: string[];
    initial?: PropValue;
    required: boolean;
    // The project does not tell the type, so only the current value is known.
    untyped?: boolean;
    // This place does not set the prop, so the component uses its own default.
    isDefault?: boolean;
}

// What the build of a preview found in the project.
export interface Diagnostics {
    aliases: string[];
    plugins: string[];
    tailwind: boolean;
    // The plugins that failed, for example because they need another version of Vite.
    failed?: string[];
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
    diagnostics?: Diagnostics;
    theme?: Theme;
    // This source has no folder of the person, so a change is only a patch.
    patchOnly?: boolean;
    version?: string;
    entry?: EntrySource;
    // The project paths of the images that are only in the design.
    images?: string[];
    document: string;
    // Only the layers are known, or also the effect of their classes. The document is empty.
    outline?: 'layers' | 'styles';
    // The components in the document that a changed version can replace.
    parts?: string[];
    source: Instance;
    colors?: Record<string, string>;
    // The colors that Tailwind adds to those of the project.
    palette?: Record<string, string>;
    // The other tokens of the project, such as a radius or a distance.
    measures?: Record<string, DesignToken>;
}

export interface Picture {
    name: string;
    url?: string;
    // The size of the file in pixels.
    natural?: { w: number; h: number };
    alt?: string;
    // The code chooses the text for screen readers.
    fixedAlt?: boolean;
}

export interface ChildView extends Box {
    // A name that says more than the tag in the code.
    title?: string;
    // Where the component comes from, if the canvas can only show it.
    origin?: string;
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
        // The Tailwind classes without a fixed place in the code.
        unplaced?: string[];
        style: ElementStyle;
        links: ElementStyle;
        depth: number;
        label: string;
        picture?: Picture;
        // The layer shows a text that only the code can change.
        fixedText?: boolean;
    };
    componentPath?: string;
    importName?: string;
    id: string;
    name: string;
    line: number;
    fields: Field[];
    // Props that the code sets, with their current values. The canvas cannot change them here.
    controlled: Field[];
    locked: string[];
}
