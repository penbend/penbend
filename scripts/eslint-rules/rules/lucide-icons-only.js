const ICON_LIBRARY = /(^|[/@-])(icons?|heroicons|phosphor|tabler|iconify|iconoir|feather|remixicon|mdi|fontawesome|fortawesome|ionicons|octicons|lucide(?!\/vue$))([/-]|$)|^~icons\//i;

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Allow icons from @lucide/vue only' },
    messages: {
      lucideOnly: '`{{source}}` is another icon set. Icons come from `@lucide/vue` only.',
    },
    schema: [],
  },
  create(context) {
    const check = (node) => {
      const source = node.source?.value;

      if (typeof source === 'string' && ! /^(\.|\/|@\/)/.test(source) && ICON_LIBRARY.test(source)) {
        context.report({ node: node.source, messageId: 'lucideOnly', data: { source } });
      }
    };

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};
