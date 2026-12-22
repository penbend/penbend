import { nodesIn } from './textPlaces.ts';

import type { Node } from '@babel/types';

const reads = new Set([
    'Identifier',
    'MemberExpression',
    'OptionalMemberExpression',
    'TSNonNullExpression',
    'BinaryExpression',
    'LogicalExpression',
    'StringLiteral',
    'NumericLiteral',
    'TemplateLiteral',
    'TemplateElement',
]);

// The canvas reads the key of a row a second time, so the key must not change anything.
export function readsOnly(node: Node): boolean {
    return reads.has(node.type) && nodesIn(node).every(readsOnly);
}
