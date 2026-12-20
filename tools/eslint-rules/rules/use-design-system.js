import { staticAttribute, visit } from '../lib/template.js';

const controls = new Map([
  ['button', 'Button or ToolButton'],
  ['input', 'TextField or InputControl'],
  ['select', 'SelectField or SelectControl'],
  ['textarea', 'TextareaControl'],
  ['dialog', 'Dialog or DialogSurface'],
]);
const color = /#[\da-f]{3,4}(?:[\da-f]{2}){0,2}\b|\b(?:rgba?|hsla?|oklch)\(\s*\d/i;

export default {
  meta: {
    type: 'problem',
    schema: [{ type: 'array', items: { type: 'string' } }],
    messages: {
      control: 'Use {{ alternative }} from the shared design system.',
      color: 'Use a theme token for UI colors.',
      duplicate: 'Extend the shared {{ name }} component in the design system.',
    },
  },
  create(context) {
    return visit(context, {
      VElement(node) {
        const alternative = controls.get(node.rawName);
        if (!alternative) return;
        // Directory handles need a native file input and are never displayed.
        if (node.rawName === 'input' && staticAttribute(node, 'type')?.value?.value === 'file'
            && staticAttribute(node, 'hidden') && staticAttribute(node, 'webkitdirectory')) return;
        context.report({ node: node.startTag, messageId: 'control', data: { alternative } });
      },
      VAttribute(node) {
        const key = node.directive ? node.key.argument?.name : node.key.name;
        if (!['class', 'style', 'fill', 'stroke', 'color'].includes(key) || !node.value) return;
        if (color.test(context.sourceCode.getText(node.value))) {
          context.report({ node, messageId: 'color' });
        }
      },
    }, {
      Program(node) {
        const name = context.filename.split(/[\\/]/).pop().replace(/\.vue$/, '');
        if (context.options[0]?.includes(name)) context.report({ node, messageId: 'duplicate', data: { name } });
      },
    });
  },
};
