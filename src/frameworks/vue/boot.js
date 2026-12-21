// Runs inside the preview frame. Only the entry component has canvas refs.
window.mountPreview = function mountPreview(load, css, setup, path) {
    function describe(options, values, name) {
        const fields = []
        for (const [key, def] of Object.entries(options || {})) {
            const type = def?.type || def
            const optionsForKey = setup?.choices?.[name]?.[key]
            // A standalone text input can accept string, number or null. Use its string
            // variant for draft values and keep nested edits on the source-safe subset.
            const acceptsText =
                !values &&
                Array.isArray(type) &&
                type.includes(String) &&
                type.every((t) => t === String || t === Number || t === null)
            const kind =
                type === String || acceptsText || (Array.isArray(optionsForKey) && !def?.type)
                    ? 'string'
                    : type === Number
                      ? 'number'
                      : type === Boolean
                        ? 'boolean'
                        : null
            const initial = values ? values[key] : def?.default
            if (kind)
                fields.push({
                    key,
                    kind,
                    options: optionsForKey,
                    initial: typeof initial === kind ? initial : undefined,
                    required: !!def?.required,
                })
        }
        return fields
    }
    window.startCanvas(({ canvasRef, fail, committed, pageLabels, projected, projectedLayers }) => {
        const style = document.createElement('style')
        style.textContent = css
        document.head.append(style)
        const component = load()
        function nodeOf(vm) {
            if (vm instanceof Element) {
                return vm
            }
            const element = vm?.$el
            const anchor = vm?.$?.subTree?.anchor
            if (!anchor || element instanceof Element) {
                return element
            }
            // A Vue fragment starts at a text anchor. Stop at its closing anchor
            // even when all of the component's conditional children are hidden.
            for (let node = element?.nextSibling; node && node !== anchor; node = node.nextSibling) {
                if (node instanceof HTMLElement) {
                    return node
                }
            }
        }
        function boundsFor(vm, element) {
            const anchor = vm?.$?.subTree?.anchor
            if (!anchor || vm.$el instanceof Element || !anchor.isConnected) {
                return element.getBoundingClientRect()
            }
            const range = document.createRange()
            range.setStartAfter(vm.$el)
            range.setEndBefore(anchor)
            return range.getBoundingClientRect()
        }
        const definitions = new WeakMap()
        function mark(vnode, address) {
            const vm = vnode.component?.proxy ?? vnode.el
            const element = nodeOf(vm)
            if (element instanceof Element) definitions.set(element, { vm, address })
        }
        const nested = Vue.shallowRef({})
        const classes = Vue.shallowRef({})
        let texts = {}
        const slotTexts = Vue.shallowRef({})
        const itemLabels = Vue.shallowRef({})
        // Track the actual text VNodes supplied by this instance. Matching by label
        // alone would confuse equal text in two different slots.
        let suppliedSlots = {}
        let slotLayers = []
        function renderSlots() {
            projected.clear()
            projectedLayers.clear()
            const names = new Set([...Object.keys(suppliedSlots), ...slotLayers.map((n) => n.name)])
            if (!names.size) return
            return Object.fromEntries(
                [...names].map((name) => [
                    name,
                    () => {
                        const items = slotLayers.filter((n) => n.name === name)
                        function placeholder(item) {
                            const vnode = Vue.h('span', {
                                key: item.id,
                                'aria-hidden': 'true',
                                style: {
                                    display: 'inline-block',
                                    verticalAlign: 'middle',
                                    flex: 'none',
                                    width: item.w + 'px',
                                    height: item.h + 'px',
                                },
                            })
                            projectedLayers.set(item.id, vnode)
                            return vnode
                        }
                        const nodes = items.filter((n) => n.before).map(placeholder)
                        if (suppliedSlots[name]) {
                            const vnode = Vue.createTextVNode(suppliedSlots[name])
                            projected.set(name, vnode)
                            nodes.push(vnode)
                        }
                        return nodes.concat(items.filter((n) => !n.before).map(placeholder))
                    },
                ]),
            )
        }
        const originals = new WeakMap()
        let current
        return {
            fields: describe(component.props, undefined, component.__name),
            nodeOf,
            boundsFor,
            definitionAt: (element) => definitions.get(element),
            isFragment: (vm) => !(vm instanceof Element) && !(vm?.$el instanceof Element),
            fieldsFor(vm, id) {
                if (vm instanceof Element || nodeOf(vm).getAttribute('data-canvas-root') === id) return
                return describe(vm.$options.props, vm.$props, vm.$options.__name)
            },
            beforeMeasure(refs) {
                // Update literal text before measuring any of the affected layers.
                for (const [id, el] of refs) {
                    if (!(el instanceof HTMLElement)) continue
                    const node = el.firstChild
                    if (node?.nodeType === Node.TEXT_NODE && !node.nextSibling) {
                        if (Object.hasOwn(texts, id)) {
                            if (!originals.has(node)) originals.set(node, node.data)
                            if (node.data !== texts[id]) node.data = texts[id]
                        } else if (originals.has(node)) {
                            node.data = originals.get(node)
                            originals.delete(node)
                        }
                    }
                }
            },
            update(data) {
                slotLayers = data.slotLayers ?? []
                suppliedSlots = { ...data.slots }
                const next = data.values
                nested.value = data.nested || {}
                classes.value = data.classes || {}
                texts = data.texts || {}
                slotTexts.value = texts
                itemLabels.value = data.itemLabels ?? {}
                if (current) {
                    current.value = next
                    Vue.nextTick(committed)
                    return
                }
                current = Vue.shallowRef(next)
                const context = { path }
                const render = () => Vue.h(component, { ...current.value }, renderSlots())
                const app = Vue.createApp({ render: () => (context.wrap ? context.wrap(render) : render()) })
                app.config.globalProperties.$canvasProps = (id) => nested.value[id] || {}
                app.config.globalProperties.$canvasSlot = (address, original) => {
                    const [id, name] = address.split(':')
                    const value = slotTexts.value[address] ?? original
                    if (!pageLabels.has(id)) pageLabels.set(id, new Map())
                    pageLabels.get(id).set(name ? '$slot-' + name : '$text', value)
                    return value
                }
                app.config.globalProperties.$canvasItem = window.$canvasItem
                app.config.globalProperties.$canvasLabel = (id, value) =>
                    window.$canvasLabel(id, value, itemLabels.value)
                app.config.globalProperties.$canvasRef = canvasRef
                app.config.globalProperties.$canvasMark = mark
                // Functional components can return a DOM node directly, including SVG.
                // Expose only roots that actually forwarded the instance attributes.
                app.config.globalProperties.$canvasRoot = id => vm => {
                    const el = nodeOf(vm)
                    canvasRef(id)(el instanceof Element && el.getAttribute('data-canvas-root') === id ? el : null)
                }
                app.config.globalProperties.$canvasClass = (id, initial) => classes.value[id] ?? initial
                app.config.errorHandler = fail
                const mount = () => {
                    app.mount('#preview')
                    Vue.nextTick(committed)
                }
                if (setup)
                    Promise.resolve()
                        .then(() => setup(app, context))
                        .then(mount)
                        .catch(fail)
                else mount()
            },
        }
    })
};
