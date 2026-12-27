import type { TemplateChildNode } from '@vue/compiler-dom';

// A left/right pair maps naturally to the pointer. Other named slots get
// equal-width drop regions, in declaration order.
export function outletAt(names: string[], fraction: number): string | undefined {
    if (! names.length) {
        return;
    }

    if (names.includes('leading') && names.includes('trailing')) {
        return fraction < 0.5 ? 'leading' : 'trailing';
    }

    return names[Math.max(0, Math.min(names.length - 1, Math.floor(fraction * names.length)))];
}

// A default slot without contents of its own leaves an empty place.
export function needsText(nodes: TemplateChildNode[]): boolean {
    return nodes.some(
        (node) =>
            node.type === 1 &&
            ((node.tag === 'slot' && ! node.props.length && ! node.children.length) ||
                needsText(node.children)),
    );
}

// Only expose outlets whose caller can supply ordinary, unscoped content.
export function slotOutlets(nodes: TemplateChildNode[]): Record<string, string> {
    const slots: Record<string, string> = {};

    function visit(children: TemplateChildNode[]): void {
        for (const node of children) {
            if (node.type !== 1) {
                continue;
            }

            if (
                node.tag === 'slot' &&
                node.props.every((attribute) => attribute.type === 6 && attribute.name === 'name')
            ) {
                const currentAttribute = node.props[0];
                const name =
                    currentAttribute?.type === 6 ? currentAttribute.value?.content : 'default';

                if (name && /^[a-zA-Z][\w-]{0,80}$/.test(name) && ! (name in Object.prototype)) {
                    const first = node.children[0];
                    slots[name] =
                        node.children.length === 1 && first.type === 2 ? first.content.trim() : '';
                }
            }

            visit(node.children);
        }
    }

    visit(nodes);

    return slots;
}
