import { encode } from '../../core/encode.ts';
import { safeKey } from '../../core/propShape.ts';

import type { PropObject, PropValue } from '../../core/model.ts';
import type { Node } from '@babel/types';

export interface LiteralRange {
    path: string[];
    start: number;
    end: number;
}

export function literalValue(
    node?: Node | null,
    ranges?: LiteralRange[],
    path: string[] = [],
): PropValue | undefined {
    const depth = path.length;

    if (! node || depth > 8) {
        return;
    }

    if (ranges && node.start != null && node.end != null) {
        ranges.push({ path, start: node.start, end: node.end });
    }

    if (
        node.type === 'StringLiteral' ||
        node.type === 'BooleanLiteral' ||
        node.type === 'NumericLiteral'
    ) {
        return node.value;
    }

    if (
        node.type === 'UnaryExpression' &&
        node.operator === '-' &&
        node.argument.type === 'NumericLiteral'
    ) {
        return -node.argument.value;
    }

    if (node.type === 'ArrayExpression' && node.elements.length <= 100) {
        const result: PropValue[] = [];

        for (const element of node.elements) {
            const value = literalValue(element, ranges, [...path, String(result.length)]);

            if (value === undefined) {
                return;
            }

            result.push(value);
        }

        return result;
    }

    if (node.type === 'ObjectExpression' && node.properties.length <= 100) {
        const result: PropObject = {};

        for (const item of node.properties) {
            if (item.type !== 'ObjectProperty' || item.computed || item.shorthand) {
                return;
            }

            let key = '';

            if (item.key.type === 'Identifier') {
                key = item.key.name;
            } else if (item.key.type === 'StringLiteral') {
                key = item.key.value;
            }

            const value = literalValue(item.value, ranges, [...path, key]);

            if (! safeKey(key) || Object.hasOwn(result, key) || value === undefined) {
                return;
            }

            result[key] = value;
        }

        return result;
    }
}

// Keep keys, comments and sibling formatting intact when a leaf changes.
// A list resize or a new object key replaces only that collection.
export function literalEdits(
    source: string,
    ranges: LiteralRange[],
    before: PropValue,
    after: PropValue,
    jsx: boolean,
): { start: number; end: number; text: string }[] {
    const edits: { start: number; end: number; text: string }[] = [];
    const positions = new Map(ranges.map((range) => [range.path.join('.'), range]));

    function visit(previous: PropValue, next: PropValue, path: string[]): void {
        if (previous === next) {
            return;
        }

        if (
            typeof previous === 'object' &&
            typeof next === 'object' &&
            Array.isArray(previous) === Array.isArray(next) &&
            Object.keys(previous).length === Object.keys(next).length &&
            Object.keys(previous).every((key) => Object.hasOwn(next, key))
        ) {
            for (const [key, value] of Object.entries(next)) {
                visit((previous as PropObject)[key], value, [...path, key]);
            }

            return;
        }

        const range = positions.get(path.join('.'))!;
        const json = JSON.stringify(next).replaceAll('<', '\\u003c');
        let text = json;

        if (typeof next === 'string' && source[range.start] === '\'') {
            text = '\'' + json.slice(1, -1).replaceAll('\'', '\\\'') + '\'';

            if (! jsx) {
                text = encode(text);
            }
        } else if (! jsx) {
            text = encode(json).replaceAll('\'', '&#39;');
        }

        edits.push({ start: range.start, end: range.end, text });
    }

    visit(before, after, []);

    return edits;
}
