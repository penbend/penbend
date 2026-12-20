// Existing installations can keep using their browser data without copying drafts
// or moving recovery copies between IndexedDB databases.
const prefix =
    typeof document === 'undefined'
        ? undefined
        : document.querySelector<HTMLMetaElement>('meta[name="browser-storage-prefix"]')?.content;
const namespace = prefix && /^[a-z][a-z0-9_-]*$/.test(prefix) ? prefix : 'penbend';

export function browserKey(name: string): string {
    return namespace + '.' + name;
}
