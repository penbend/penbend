// Runs inside the preview frame. Only the entry component has canvas refs.
window.mountPreview = function mountPreview(load, css, setup, path, start) {
    function describe(options, values, name, given) {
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
            const untyped = !kind && !!values && ['string', 'number', 'boolean'].includes(typeof initial)
            if (kind || untyped)
                fields.push({
                    key,
                    kind: kind ?? typeof initial,
                    options: optionsForKey,
                    initial: untyped || typeof initial === kind ? initial : undefined,
                    required: !!def?.required,
                    untyped,
                    isDefault: !!given && !given.has(key),
                })
        }
        return fields
    }
    window.startCanvas(({ canvasRef, fail, committed, projected, projectedLayers }) => {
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
        // A wrapper component and the component inside it can share one element. The owner is
        // the component that has the tag in its own template, also if the tag fills a slot.
        const marks = new WeakMap()
        // A functional component returns its element directly. The element can only take a
        // style from the tag if it received the attributes of the tag.
        const closed = new WeakMap()
        function readRoot(vm, address) {
            if (!(vm instanceof Element)) return
            if (!closed.has(vm)) closed.set(vm, new Set())
            if (vm.getAttribute('data-canvas-root') === address) closed.get(vm).delete(address)
            else closed.get(vm).add(address)
        }
        function mark(vnode, address) {
            const vm = vnode.component?.proxy ?? vnode.el
            const element = nodeOf(vm)
            if (!(element instanceof Element)) return
            if (vnode.component) readRoot(vm, address)
            if (!marks.has(element)) marks.set(element, new Map())
            marks.get(element).set(address, { vm, address, owner: vnode.ctx })
        }
        const marksAt = (element) => marks.get(element)?.values() ?? []
        // A component can have several root elements, or show a part in another place.
        function* marksIn(vm) {
            for (const element of document.body.querySelectorAll('*')) {
                for (const item of marksAt(element)) {
                    if (item.owner === vm.$) yield item
                }
            }
        }
        // A style on a component only shows if the component passes it to its root element.
        function passesStyle({ vnode, subTree, type }) {
            const key = 'data-canvas-root'
            if (type.inheritAttrs === false || subTree.props?.[key] !== vnode.props?.[key]) return false
            return !subTree.component?.proxy || passesStyle(subTree.component)
        }
        function takesStyle({ vm, address }) {
            if (vm instanceof Element) return !closed.get(vm)?.has(address)
            return vm.$.vnode.props?.['data-canvas-root'] === address && passesStyle(vm.$)
        }
        const nested = Vue.shallowRef({})
        const classes = Vue.shallowRef({})
        const draft = Vue.shallowRef({})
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
        // Templates in the application out of sight must not report their layers.
        function quietContext(app) {
            const context = Object.create(app._context)
            context.config = {
                ...app.config,
                errorHandler() {},
                globalProperties: Object.defineProperties(
                    {},
                    Object.getOwnPropertyDescriptors(app.config.globalProperties),
                ),
            }
            return Object.assign(context.config.globalProperties, {
                $canvasProps: () => ({}),
                $canvasItem: (id) => id,
                $canvasText: (id, key, value) => value,
                $canvasRef: () => () => {},
                $canvasMark() {},
                $canvasRoot: () => () => {},
                $canvasClass: (id, initial) => initial,
            }) && context
        }
        // Find the values that the layout and the page around the component provide. Without
        // the component on the page, use the values of the whole application.
        function providedValues(root, app) {
            const values = new Map()
            let place
            function add(scope) {
                for (; scope && scope !== app._context.provides; scope = Object.getPrototypeOf(scope)) {
                    for (const key of Reflect.ownKeys(scope)) {
                        if (!values.has(key)) values.set(key, scope[key])
                    }
                }
            }
            function visit(vnode) {
                if (place || !vnode || typeof vnode !== 'object') return
                if (vnode.component && vnode.type === component) {
                    place = vnode.component
                    return
                }
                if (vnode.component) {
                    add(vnode.component.provides)
                    visit(vnode.component.subTree)
                }
                visit(vnode.suspense?.activeBranch)
                if (Array.isArray(vnode.children)) vnode.children.forEach(visit)
            }
            visit(root)
            if (place) {
                values.clear()
                add(place.parent?.provides)
            }
            return values
        }
        // Let the start file add its plugins to the app of this preview.
        async function runApplication(app) {
            const { mount } = app
            let root
            let hidden
            const mounted = new Promise((resolve) => {
                window.$canvasCreateApp = (options, props) => {
                    // A second application belongs to a dialog or a message.
                    if (root) return Vue.createApp(options, props)
                    root = options
                    app.mount = (target) => {
                        const element =
                            (typeof target === 'string' ? document.querySelector(target) : target) ??
                            document.createElement('div')
                        // A router checks if its pages are in the element of the app.
                        app._container = element
                        resolve(element)
                        if (root === component) return
                        hidden = Vue.h(root, props)
                        hidden.appContext = quietContext(app)
                        element.textContent = ''
                        Vue.render(hidden, element)
                        return hidden.component?.proxy
                    }
                    return app
                }
            })
            await window.runProject(start, mounted)
            // An app that broke before it mounted already has a part of its plugins.
            if (root && root !== component && !hidden) app.mount(document.createElement('div'))
            app.mount = mount
            app.config.errorHandler = fail
            return providedValues(hidden, app)
        }
        let current
        return {
            fields: describe(component.props, undefined, component.__name),
            nodeOf,
            boundsFor,
            marksAt,
            marksIn,
            takesStyle,
            // A text of a component belongs to the template of that component.
            hasLabel: (vm, label) => !marks.has(label) || Array.from(marksAt(label)).some(({ owner }) => owner === vm.$),
            isFragment: (vm) => !(vm instanceof Element) && !(vm?.$el instanceof Element),
            fieldsFor(vm, address) {
                if (vm instanceof Element) return takesStyle({ vm, address }) ? undefined : []
                const given = Object.entries(vm.$.vnode.props ?? {}).filter(([, value]) => value !== undefined)
                return describe(
                    vm.$options.props,
                    vm.$props,
                    vm.$options.__name,
                    new Set(given.map(([key]) => Vue.camelize(key))),
                )
            },
            update(data) {
                slotLayers = data.slotLayers ?? []
                suppliedSlots = { ...data.slots }
                const next = data.values
                nested.value = data.nested || {}
                classes.value = data.classes || {}
                draft.value = { texts: data.texts, itemLabels: data.itemLabels }
                if (current) {
                    current.value = next
                    Vue.nextTick(committed)
                    return
                }
                current = Vue.shallowRef(next)
                const context = { path }
                const render = () => Vue.h(component, { ...current.value }, renderSlots())
                let provided = new Map()
                const app = Vue.createApp({
                    setup() {
                        for (const [key, value] of provided) Vue.provide(key, value)
                        return () => (context.wrap ? context.wrap(render) : render())
                    },
                })
                app.config.globalProperties.$canvasProps = (id) => nested.value[id] || {}
                app.config.globalProperties.$canvasItem = window.$canvasItem
                app.config.globalProperties.$canvasText = (id, key, value) =>
                    window.$canvasText(id, key, value, draft.value)
                app.config.globalProperties.$canvasRef = canvasRef
                app.config.globalProperties.$canvasMark = mark
                app.config.globalProperties.$canvasRoot = (id) => (vm) => {
                    readRoot(vm, id)
                    canvasRef(id)(vm)
                }
                app.config.globalProperties.$canvasClass = (id, initial) => classes.value[id] ?? initial
                app.config.errorHandler = fail
                const mount = () => {
                    app.mount('#preview')
                    Vue.nextTick(committed)
                }
                async function prepare() {
                    if (setup) await setup(app, context)
                    else provided = await runApplication(app)
                    mount()
                }
                if (setup || start) prepare().catch(fail)
                else mount()
            },
        }
    })
};
