import { boundAttribute, isTag, staticAttribute, visit } from '../lib/template.js';

// The template parser lowercases attribute names, so `iconOnly` reads as `icononly`.
const ICON_ONLY = ['icon-only', 'icononly'];

function has(element, names) {
  return names.some((name) => staticAttribute(element, name) !== null || boundAttribute(element, name) !== null);
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'An icon-only Button needs an aria-label' },
    messages: {
      nameless: 'An icon-only Button needs an aria-label: its name for a screen reader.',
    },
    schema: [],
  },
  create(context) {
    return visit(context, {
      VElement(element) {
        if (! isTag(element, 'Button') || ! has(element, ICON_ONLY) || has(element, ['aria-label'])) {
          return;
        }

        context.report({ node: element.startTag, messageId: 'nameless' });
      },
    });
  },
};
