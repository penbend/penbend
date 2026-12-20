/**
 * Runs `template` over a .vue file's template and `script` over its script; a
 * plain .ts file has no template, so only `script` runs there.
 */
export function visit(context, template, script = {}) {
  const services = context.sourceCode.parserServices;

  if (services?.defineTemplateBodyVisitor === undefined) {
    return script;
  }

  return services.defineTemplateBodyVisitor(template, script);
}

/** `Button`, `button-group` and `ButtonGroup` compare equal. */
function tagName(element) {
  return element.rawName.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()).replace(/^\w/, (letter) => letter.toUpperCase());
}

export function isTag(element, name) {
  return tagName(element) === name;
}

export function staticAttribute(element, name) {
  return element.startTag.attributes.find((attribute) => ! attribute.directive && attribute.key.name === name) ?? null;
}

export function boundAttribute(element, name) {
  return element.startTag.attributes.find((attribute) => attribute.directive
    && attribute.key.name.name === 'bind'
    && attribute.key.argument?.type === 'VIdentifier'
    && attribute.key.argument.name === name) ?? null;
}
