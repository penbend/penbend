import { type App, cloneVNode, defineComponent, h, type VNode } from 'vue';

import { type CanvasSnapshot, canvasSnapshot, readCanvas, readIndex } from '../../core/canvasFiles';
import { useEditor } from '../useEditor';
import { editorSnapshot } from './poster';

interface PreviewContext {
    wrap?: (render: () => VNode) => VNode;
}

export function previewEditor(app: App, context: PreviewContext, file: string): void {
    if (file.startsWith('local/') || file.startsWith('controls/')) {
        return;
    }

    const snapshot = editorSnapshot();
    app.provide(canvasSnapshot, snapshot);

    if (file === 'Editor.vue') {
        context.wrap = (render) => h('div', { id: 'editor' }, [render()]);

        return;
    }

    // Top-level panels normally receive their session from Editor.vue.
    if (
        [
            'sidebar/Sidebar.vue',
            'inspector/Inspector.vue',
            'canvas/Canvas.vue',
            'review/Review.vue',
        ].includes(file)
    ) {
        const panel = defineComponent({
            setup(_, { slots }) {
                const editor = useEditor(
                    () => {},
                    () => {},
                );

                return () => {
                    const content = slots.default!({ editor });
                    const canvas = file === 'canvas/Canvas.vue';
                    const body = canvas
                        ? h('main', { class: 'free-canvas', ref: 'stage' }, content)
                        : content;

                    return h('div', { class: 'studio', 'data-appearance': 'dark' }, body);
                };
            },
        });
        context.wrap = (render) =>
            h('div', { id: 'editor' }, [
                h(panel, null, {
                    default: (props: Record<string, unknown>) => cloneVNode(render(), props),
                }),
            ]);

        return;
    }

    const props = panelProps(file, snapshot);
    context.wrap = (render) => panelPreview(file, render, props);
}

function panelPreview(file: string, render: () => VNode, props: Record<string, unknown>): VNode {
    const panel = cloneVNode(render(), props);
    // Narrow panel previews would otherwise trigger the editor’s mobile overlay layout.
    const sidebar = { width: '100%', position: 'static' };
    let content = panel;

    if (['sidebar/_Layers.vue', 'sidebar/_Canvases.vue', 'sidebar/_Header.vue'].includes(file)) {
        const child =
            file === 'sidebar/_Canvases.vue'
                ? h('section', { class: 'browser-content design' }, [panel])
                : panel;
        content = h('aside', { class: 'left', style: sidebar }, [child]);
    } else if (file.startsWith('inspector/')) {
        content = h('aside', { class: 'right', style: sidebar }, [panel]);
    }

    return h('div', { id: 'editor' }, [
        h('div', { class: 'studio', 'data-appearance': 'dark' }, [content]),
    ]);
}

function panelProps(file: string, snapshot: CanvasSnapshot): Record<string, unknown> {
    const { store, selected } = snapshot;
    const index = readIndex(store);
    const page = readCanvas(store, index.active).history.current;
    const layer = page.nodes.find((item) => item.id === selected);

    switch (file) {
        case 'sidebar/_Layers.vue':
            return {
                page,
                selected,
                selection: [selected],
                childId: '',
                activeSlot: '',
                focused: false,
            };
        case 'sidebar/_Canvases.vue':
            return { index, current: index.items[0], disabled: false, manage: () => undefined };
        case 'inspector/Properties.vue':
            return { page, layer, breakpoint: 'base' };
        case 'toolbar/DrawingTools.vue':
            return { left: true, pan: false, light: false };
        case 'inspector/_Header.vue':
            return { canvasName: index.items[0].name, canExport: true, actions: [] };
        case 'canvas/_Controls.vue':
            return { scale: 1.35 };
        case 'canvas/_Resize.vue':
            return { box: layer, supportsHug: () => false };
        case 'canvas/CanvasTools.vue':
            return {
                path: [page.nodes[0], layer].map((item) => ({
                    name: item?.name,
                    layer: item?.id,
                    child: '',
                    component: false,
                })),
            };
        default:
            return {};
    }
}
