/** The utility a class names, without its variants or `!`: `md:hover:!text-xs` is `text-xs`. */
function utility(token) {
  let depth = 0;
  let start = 0;

  for (let index = 0; index < token.length; index++) {
    const character = token[index];

    if (character === '[' || character === '(') {
      depth++;
    } else if (character === ']' || character === ')') {
      depth--;
    } else if (character === ':' && depth === 0) {
      start = index + 1;
    }
  }

  return token.slice(start).replace(/^!/, '').replace(/!$/, '');
}

export function utilities(value) {
  return value.split(/\s+/).filter((token) => token !== '').map(utility);
}
