import { fields, previews, sourceChanges } from './preview/session';
import { localCatalog, selectRoot } from './preview/vite';

export { type OpeningLibrary, openLibrary, selectedRoot } from './preview/vite';

export function selectProject(id: string): void {
    localCatalog.value = undefined;
    selectRoot(id);
}

export function clearProject(): void {
    localCatalog.value = undefined;
    sourceChanges.clear();
    previews.clear();
    fields.clear();
}
