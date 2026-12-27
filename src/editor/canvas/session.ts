import type { Breakpoint, Kind, Page } from '../../core/model';
import type { ComponentFocus } from '../componentFocus';
import type { useSelection } from './useSelection';
import type { ComputedRef, Ref, TemplateRef } from 'vue';

export type CanvasSelection = ReturnType<typeof useSelection>;

export type CanvasModal =
    | false
    | 'extract'
    | 'variants'
    | 'export'
    | 'review'
    | 'colors'
    | 'remote'
    | 'compare'
    | 'create'
    | 'changes'
    | 'archive';

export interface CanvasSession {
    stage: TemplateRef<HTMLElement>;
    page: ComputedRef<Page>;
    basePage: ComputedRef<Page>;
    working: ComputedRef<Page | undefined>;
    live: Ref<Page | undefined>;
    focus: Ref<ComponentFocus | undefined>;
    breakpoint: Ref<'base' | Breakpoint>;
    change: (edit: (draft: Page) => void) => void;
    complete: (step: Page, edit: (draft: Page) => void) => void;
    saveEdit: (draft: Page) => void;
    toast: (text: string) => void;
}

export interface CanvasTools {
    drawing: Ref<Kind | undefined>;
    hand: Ref<boolean>;
    space: Ref<boolean>;
    hover: Ref<string>;
    modal: Ref<CanvasModal>;
    editing: Ref<string>;
    library: Ref<boolean>;
    pan: ComputedRef<boolean>;
    tab: Ref<string>;
    tool: (kind?: Kind) => void;
}
