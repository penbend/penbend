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
    window.startCanvas(({ canvasRef, fail, failPart, committed, forget, projected, projectedLayers }) => {
        const style = document.createElement('style')
        style.textContent = css
        document.head.append(style)
        // A changed component takes the place of the one in this bundle, for the whole application.
        const parts = window.$canvasParts ?? {}
        for (const [name, create] of window.$canvasPatches ?? []) {
            const { component: old, scope } = parts[name]
            const modules = scope()
            const next = create((source, key) => (source === 'vue' && key !== '*' ? Vue[key] : modules[source][key]))
            for (const key of Object.keys(old)) if (!(key in next)) delete old[key]
            Object.assign(old, next)
        }
        const component = window.$canvasMain ? parts[window.$canvasMain].component : load()
        // A component can show only another component. It can also give its ref an element of its
        // own, so read what it renders.
        function rootOf(vm) {
            let root = vm?.$?.subTree
            while (root?.component) root = root.component.subTree
            return root
        }
        function nodeOf(vm) {
            if (vm instanceof Element) return vm
            const root = rootOf(vm)
            if (!root || root.el instanceof Element) return root?.el
            // A Vue fragment starts at a text anchor. Stop at its closing anchor
            // even when all of the component's conditional children are hidden.
            for (let node = root.anchor && root.el?.nextSibling; node && node !== root.anchor; node = node.nextSibling) {
                if (node instanceof Element) return node
            }
        }
        function boundsFor(vm, element) {
            const root = rootOf(vm)
            if (!root?.anchor || root.el instanceof Element || !root.anchor.isConnected) {
                return element.getBoundingClientRect()
            }
            const range = document.createRange()
            range.setStartAfter(root.el)
            range.setEndBefore(root.anchor)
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
        function passesStyle({ vnode, subTree }) {
            const key = 'data-canvas-root'
            if (subTree.props?.[key] !== vnode.props?.[key]) return false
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
                $canvasClass: (id, value) => value,
            }) && context
        }
        // Find the values that the layout and the page around the component provide, and the props
        // that they give it. Without the component on the page, use the values of the application.
        function valuesAround(root, app) {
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
            // The component shows as it is, so it only takes the props that it cannot do without.
            const { props = {} } = component
            const isNeeded = (name) => (Array.isArray(props) ? props.includes(name) : props[name]?.required)
            const given = Object.entries(place?.vnode.props ?? {}).filter(([key]) => isNeeded(Vue.camelize(key)))
            return { provided: values, given: Object.fromEntries(given) }
        }
        // The application shows its page with the draft. Its other parts are not layers.
        window.$canvasInApp = (page) => {
            const view = (given, { slots }) => Vue.h(component, { ...given, ...current?.value }, slots)
            // A function has a name of its own, and passes all props on.
            const own = { name: undefined, props: undefined, emits: undefined, inheritAttrs: false }
            return Object.defineProperties(view, Object.getOwnPropertyDescriptors({ ...page, ...own }))
        }
        // Let the start file add its plugins to the app of this preview.
        async function runApplication(app) {
            const { mount } = app
            let root
            let hidden
            let view
            const mounted = new Promise((resolve) => {
                window.$canvasCreateApp = (options, props) => {
                    // A second application belongs to a dialog or a message.
                    if (root) return Vue.createApp(options, props)
                    root = options
                    app.mount = (target) => {
                        const element =
                            (typeof target === 'string' ? document.querySelector(target) : target) ??
                            Object.assign(document.createElement('div'), {
                                id: /^#([\w-]+)$/.exec(target)?.[1] ?? '',
                            })
                        // A router checks if its pages are in the element of the app.
                        app._container = element
                        resolve(element)
                        if (root === component) return
                        if (start.isRead && start.isOpened) {
                            view = () => Vue.h(root, props)
                            return
                        }
                        hidden = Vue.h(root, props)
                        hidden.appContext = quietContext(app)
                        element.textContent = ''
                        Vue.render(hidden, element)
                        return hidden.component?.proxy
                    }
                    return app
                }
            })
            const place = await window.runProject(start, mounted)
            // An app that broke before it mounted already has a part of its plugins.
            if (root && root !== component && !hidden && !view) app.mount(document.createElement('div'))
            app.mount = mount
            return { place, view, ...valuesAround(hidden, app) }
        }
        const missing = window.$canvasMissing
        // The components that failed again, after the project's code could do without a value.
        const failed = new Set()
        let attempts = 0
        let isPlanned = false
        // The tree on the canvas. A tree that failed can be incomplete, so each start makes a new one.
        let tree
        let restart = () => {}
        const own = new Set([component, ...Object.values(parts).map((part) => part.component)])
        function emptyValue(type, name) {
            const kinds = [type].flat()
            if (kinds.includes(Array)) return () => []
            if (kinds.includes(String)) return ''
            if (kinds.includes(Number)) return 0
            return kinds.includes(Function) ? missing.standIn(name) : () => ({})
        }
        // Give a component an empty value for each property that it cannot do without.
        function complete(type, context) {
            const { props = {} } = type
            for (const [key, def] of Object.entries(Array.isArray(props) ? {} : props)) {
                if (!def?.required || def.type === Boolean) continue
                const value = emptyValue(def.type, key)
                type.props = { ...type.props, [key]: { ...def, required: false, default: value } }
                if (type === component) missing.names.add(key)
            }
            context.propsCache?.delete(type)
        }
        // A package does not always name its components. The component around it does.
        function nameOf({ type, vnode }) {
            const values = Object.entries(vnode.ctx?.setupState ?? {})
            return type.name ?? type.__name ?? values.find(([, value]) => value === type)?.[0]
        }
        const showContents = (props, { slots }) => () => slots.default?.({})
        // A component can fail without its application. Decide how it starts again.
        function repair(app, error, instance) {
            while (typeof instance?.type === 'function') instance = instance.parent
            const type = instance?.type
            const isNamed = missing.declare(error)
            if (attempts > 40) return false
            if (!missing.isAllowed()) {
                missing.allow(error)
                own.forEach((type) => complete(type, app._context))
                return true
            }
            if (isNamed) return true
            if (!type || type === component) return false
            if (failed.has(type) || own.has(type)) {
                // Only its contents are left. A component of the project can have a mistake.
                if (own.has(type)) failPart(error)
                else missing.names.add(nameOf(instance) ?? String(error?.message ?? error))
                Object.assign(type, { setup: showContents, render: undefined })
            } else complete(type, app._context)
            failed.add(type)
            return true
        }
        function recover(app, error, vm) {
            // Vue does not name a function that failed, but it is still the current one.
            const instance = vm?.$ ?? Vue.getCurrentInstance()
            // The next start already comes, or the error is from an earlier one.
            if (isPlanned || (tree && instance && instance.root !== tree)) return true
            if (window.$canvasUnanswered?.(error) || !repair(app, error, instance)) return false
            isPlanned = true
            Vue.nextTick(() => {
                isPlanned = false
                attempts++
                restart()
                Vue.nextTick(committed)
            })
            return true
        }
        // A plugin that is not here also takes its functions for the template with it. The project's
        // own code can do without them, but the code of a package cannot.
        function fillGlobals(app) {
            const isMissing = (target, key) =>
                typeof key === 'string' &&
                key.startsWith('$') &&
                !key.startsWith('$canvas') &&
                (target[key] ?? undefined) === undefined &&
                missing.isAllowed() &&
                !own.has(Vue.getCurrentInstance()?.type)
            app.config.globalProperties = new Proxy(app.config.globalProperties, {
                getOwnPropertyDescriptor: (target, key) =>
                    Reflect.getOwnPropertyDescriptor(target, key) ??
                    (isMissing(target, key)
                        ? { value: missing.standIn(key), configurable: true, enumerable: true, writable: true }
                        : undefined),
                get: (target, key) => (isMissing(target, key) ? missing.standIn(key) : target[key]),
            })
            // A component that only the application registers becomes a plain element.
            const plain = new Map()
            app._context.components = new Proxy(app._context.components, {
                get(target, key) {
                    const isName = typeof key === 'string' && /^[A-Z]/.test(key)
                    if (key in target || !isName || !missing.isAllowed()) return target[key]
                    missing.names.add(key)
                    if (!plain.has(key)) {
                        const setup = (props, { slots }) => () => Vue.h('span', slots.default?.({}))
                        plain.set(key, { name: 'Plain' + key, setup })
                    }
                    return plain.get(key)
                },
            })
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
            isFragment: (vm) => !(vm instanceof Element) && !(rootOf(vm)?.el instanceof Element),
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
                let around = { place: document.getElementById('preview'), provided: new Map(), given: {} }
                const render = () => around.view?.() ?? Vue.h(
                        component,
                        { ...around.given, ...current.value },
                        renderSlots(),
                    )
                const content = {
                    setup() {
                        tree = Vue.getCurrentInstance()
                        for (const [key, value] of around.provided) Vue.provide(key, value)
                        return () => (context.wrap ? context.wrap(render) : render())
                    },
                }
                const app = Vue.createApp(content)
                restart = () => {
                    tree.scope.stop()
                    forget()
                    const { place } = around
                    place.textContent = ''
                    place._vnode = null
                    const next = Vue.h(content)
                    next.appContext = app._context
                    guard(() => Vue.render(next, place))
                }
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
                app.config.globalProperties.$canvasClass = (id, value) => {
                    const edits = classes.value[id]
                    return edits ? window.$canvasClasses(Vue.normalizeClass(value), edits) : value
                }
                // An endless component can also stop Vue itself.
                function guard(start) {
                    try {
                        start()
                    } catch (error) {
                        if (!recover(app, error)) fail(error)
                    }
                }
                const mount = () => {
                    fillGlobals(app)
                    app.config.errorHandler = (error, vm) => recover(app, error, vm) || failPart(error)
                    guard(() => app.mount(around.place))
                    Vue.nextTick(committed)
                }
                async function prepare() {
                    if (setup) await setup(app, context)
                    else around = await runApplication(app)
                    mount()
                }
                if (setup || start) prepare().catch(fail)
                else mount()
            },
        }
    })
};
