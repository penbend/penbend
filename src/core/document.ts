import type { Page } from './model.ts';

export type DesignDoc = { active: string; canvases: { id: string; name: string; page: Page }[] }
