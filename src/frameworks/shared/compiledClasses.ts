import type { CompiledClass } from '../../core/classFields.ts';
import type { ChildNode, Container, Root } from 'postcss';

export interface CompiledClasses {
    classes: Map<string, CompiledClass>;
    variables: Map<string, string>;
}

const className = /^\.((?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|\P{ASCII})+)/iu;

function unescape(name: string): string {
    return name.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, code: string, character: string) =>
        code ? String.fromCodePoint(parseInt(code, 16)) : character,
    );
}

function globalVariables(root: Root): Map<string, string> {
    const variables = new Map<string, string>();

    root.walkDecls(/^--/, (declaration) => {
        const { prop, parent } = declaration;
        const value = declaration.value.trim();
        const global =
            parent?.type === 'rule' &&
            'selectors' in parent &&
            (parent.selectors as string[]).includes(':root');

        // A scoped token cannot guarantee the same value everywhere, regardless of rule order.
        if (! global || (variables.has(prop) && variables.get(prop) !== value)) {
            variables.set(prop, '');

            return;
        }

        variables.set(prop, value);
    });

    return variables;
}

// Read what every class does from the CSS that the project's own Tailwind generated.
export function readClasses(root: Root): CompiledClasses {
    const classes = new Map<string, CompiledClass>();
    let order = 0;

    function visit(nodes: ChildNode[], names: string[], states: string[], media: string[]): void {
        for (const node of nodes) {
            if (node.type === 'decl') {
                for (const name of names) {
                    const width = media
                        .map((query) =>
                            query.replace(/(?: and )?\(hover:\s*hover\)(?: and )?/g, '').trim(),
                        )
                        .filter(Boolean)
                        .join(' and ');
                    const condition = [...media]
                        .sort()
                        .concat([...states].sort())
                        .join(' ');
                    let entry = classes.get(name);

                    if (! entry) {
                        entry = { name, order, condition, media: width, declarations: {} };
                        classes.set(name, entry);
                    }

                    entry.declarations[node.prop] = {
                        value: node.value,
                        important: !! node.important,
                    };
                }
            } else if (node.type === 'atrule') {
                const isCondition = node.name === 'media' || node.name === 'container';
                visit(
                    (node as Container).nodes ?? [],
                    names,
                    states,
                    isCondition ? [...media, node.params] : media,
                );
            } else if (node.type === 'rule') {
                order += 1;

                for (const selector of node.selectors) {
                    const match = className.exec(selector);

                    if (match) {
                        const state = selector.slice(match[0].length);
                        const next = state ? [...states, state] : states;
                        visit(node.nodes, [unescape(match[1])], next, media);
                    } else if (names.length && selector.startsWith('&')) {
                        visit(node.nodes, names, [...states, selector.slice(1)], media);
                    }
                }
            }
        }
    }

    root.walkAtRules('layer', (layer) => {
        if (layer.params === 'utilities') {
            visit(layer.nodes ?? [], [], [], []);
        }
    });

    return { classes, variables: globalVariables(root) };
}

// Replace the theme variables, also those behind another one. Leave the spacing unit in place,
// because the preview measures it where the class is used.
export function resolvedValue(
    value: string,
    variables: Map<string, string>,
    depth = 0,
): string | undefined {
    const resolved = value.replace(/var\((--[\w-]+)\)/g, (reference, name: string) => {
        const next = variables.get(name);

        if (name === '--spacing' || ! next) {
            return name === '--spacing' ? reference : 'var(unknown)';
        }

        // A variable can refer to itself through another one.
        return (depth < 5 && resolvedValue(next, variables, depth + 1)) || 'var(unknown)';
    });

    return resolved.replace('var(--spacing)', '').includes('var(') ? undefined : resolved;
}
