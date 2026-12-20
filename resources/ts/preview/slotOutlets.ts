import type { TemplateChildNode } from '@vue/compiler-dom';

// A left/right pair maps naturally to the pointer. Other named slots get
// equal-width drop regions, in declaration order.
export function outletAt(names: string[], fraction: number) {
    if (! names.length) return;
    if (names.includes('leading') && names.includes('trailing'))
        return fraction < 0.5 ? 'leading' : 'trailing';
    return names[Math.max(0, Math.min(names.length - 1, Math.floor(fraction * names.length)))];
}

// Only expose outlets whose caller can supply ordinary, unscoped content.
export function slotOutlets(nodes: TemplateChildNode[]) {
    const slots: Record<string, string> = {};
    function visit(children: TemplateChildNode[]) {
        for (const node of children) {
            if (node.type !== 1) continue;
            if (node.tag === 'slot' && node.props.every((p) => p.type === 6 && p.name === 'name')) {
                const attr = node.props[0];
                const name = attr?.type === 6 ? attr.value?.content : 'default';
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
