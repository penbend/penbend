import { visit } from './template.js';

/** Calls `check(node, value)` for every string in a file: static attribute values, and string and template literals in script and template. */
export function everyString(context, check) {
  const literal = (node) => {
    if (typeof node.value === 'string') {
      check(node, node.value);
    }
  };
  const quasi = (node) => check(node, node.value.cooked ?? node.value.raw);

  return visit(
    context,
    {
      VLiteral: literal,
      Literal: literal,
      TemplateElement: quasi,
    },
    {
      Literal: literal,
      TemplateElement: quasi,
    },
  );
}
