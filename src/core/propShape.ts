import type { PropObject, PropValue } from './model.ts';

export interface PropShape {
    kind: 'string' | 'boolean' | 'number' | 'object' | 'array' | 'unknown';
    required: boolean;
    options?: string[];
    initial?: PropValue;
    members?: PropSchema;
    item?: PropShape;
}

export type PropSchema = Record<string, PropShape>;

export function safeKey(name: string): boolean {
    return (
        /^[a-zA-Z][\w-]{0,80}$/.test(name) &&
        ! (name in Object.prototype) &&
        ! /^(?:prototype|on[A-Z]|key$|ref$|innerHTML$|textContent$|dangerouslySetInnerHTML$)/.test(
            name,
        )
    );
}

export function accepts(shape: PropShape, value: unknown): value is PropValue {
    if (shape.kind === 'array') {
        const item = shape.item;

        return (
            !! item &&
            Array.isArray(value) &&
            value.length <= 100 &&
            value.every((member) => accepts(item, member))
        );
    }

    if (shape.kind === 'object') {
        const members = shape.members;

        if (! members || ! value || typeof value !== 'object' || Array.isArray(value)) {
            return false;
        }

        const data = value as PropObject;

        return (
            Object.keys(data).every(
                (key) =>
                    safeKey(key) && Object.hasOwn(members, key) && accepts(members[key], data[key]),
            ) &&
            Object.entries(members).every(
                ([key, member]) => ! member.required || Object.hasOwn(data, key),
            )
        );
    }

    if (shape.kind === 'string') {
        return (
            typeof value === 'string' &&
            value.length <= 10000 &&
            ! value.includes('\0') &&
            (! shape.options || shape.options.includes(value))
        );
    }

    if (shape.kind === 'number') {
        return (
            typeof value === 'number' &&
            Number.isFinite(value) &&
            (! shape.options || shape.options.includes(String(value)))
        );
    }

    return shape.kind === 'boolean' && typeof value === 'boolean';
}

export function emptyValue(shape: PropShape): PropValue {
    if (shape.kind === 'array') {
        return [];
    }

    if (shape.kind === 'object') {
        return Object.fromEntries(
            Object.entries(shape.members ?? {})
                .filter(([, item]) => item.required)
                .map(([key, item]) => [key, emptyValue(item)]),
        );
    }

    if (shape.kind === 'number') {
        return Number(shape.options?.[0] ?? 0);
    }

    if (shape.kind === 'boolean') {
        return false;
    }

    return shape.options?.[0] ?? '';
}
