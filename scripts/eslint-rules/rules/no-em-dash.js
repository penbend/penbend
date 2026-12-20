const EM_DASH = String.fromCharCode(0x2014);

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow the em dash character in source, copy and comments' },
    messages: {
      emDash: 'No em dash. Use a comma, a colon, a period or parentheses; a hyphen or "to" for a range.',
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        const text = context.sourceCode.text;
        let index = text.indexOf(EM_DASH);

        while (index !== -1) {
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(index),
              end: context.sourceCode.getLocFromIndex(index + 1),
            },
            messageId: 'emDash',
          });
          index = text.indexOf(EM_DASH, index + 1);
        }
      },
    };
  },
};
