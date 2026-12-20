export const files = ['Discover.vue', 'PlaceCard.vue', 'theme.css'] as const;
export type FileName = (typeof files)[number]
export type Values = Record<string, string>
export type Field = {
    file: FileName
    value: string
    line: number
    source: string
    start: number
    end: number
}
export type Snapshot = { versions: Record<FileName, string>; fields: Record<string, Field> }

export function encode(value: string) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('"', '&quot;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}
