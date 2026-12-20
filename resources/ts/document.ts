import type { Page } from './playground/model.ts';

export type DesignDoc = { active: string; canvases: { id: string; name: string; page: Page }[] }
