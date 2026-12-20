import { utilities } from '../lib/classes.js';
import { everyString } from '../lib/strings.js';

const TOO_SMALL = /^text-(xs|2xs|xxs)(\/|$)/;

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow text-xs: text-sm is the smallest step' },
    messages: {
      textXs: '`{{name}}` is below the type floor. Use `text-sm`, and make secondary text quieter with a colour token such as `text-fg-muted`, not a smaller size.',
    },
    schema: [],
  },
  create(context) {
    return everyString(context, (node, value) => {
      for (const name of utilities(value)) {
        if (TOO_SMALL.test(name)) {
          context.report({ node, messageId: 'textXs', data: { name } });
        }
      }
    });
  },
};
