// Only accept direct item properties. Instrumentation must never re-run a key function.
export interface Repetition {
    item: string;
    key: string;
}

export function itemProperty(item: string, expression: string): boolean {
    const [owner, field, ...rest] = expression.split('.');

    return owner === item && !! field && /^[a-zA-Z_$][\w$]*$/.test(field) && ! rest.length;
}

export function repetition(item: string, key: string): Repetition | undefined {
    if (itemProperty(item, key) || key === item) {
        return { item, key };
    }
}
