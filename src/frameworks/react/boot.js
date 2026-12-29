// Bundled with the project's own React runtime. The instrumented JSX only
// runs inside this frame and never changes the component files on disk.
window.mountReact = function (module, inputs, React, createRoot, setup, path, start) {
    // One file can hold more components. The name of this frame tells which one to show.
    const [main] = inputs
    const [shown, fields] = inputs.find(([name]) => name === window.name) ?? main
    const Component = module[shown]
    const isMain = shown === main[0]
    // The application opens the page of this file, and not another component in it.
    if (start && !isMain) start = { ...start, isPage: false, isOpened: false }
    window.startCanvas(({ canvasRef, fail, committed, projected, projectedLayers }) => {
        const { createElement: h, cloneElement } = React
        const missing = window.$canvasMissing
        let attempts = 0
        // After an error, the project's own code does nothing with a value that is missing.
        // A component that still fails only shows its contents.
        const types = new Map()
        const failed = new Set()
        const Contents = ({ children }) => (typeof children === 'function' ? null : children)
        window.$canvasType = (type, name) => {
            if (failed.has(type)) return Contents
            const { displayName, name: own } = type?.render ?? type?.type ?? type ?? {}
            for (const key of [type?.displayName, displayName, own]) if (key) types.set(key, { type, name })
            return type
        }
        // React only gives the names of the components around an error. The first one that the
        // project's own code uses is the one to leave out.
        function leaveOut(stack) {
            for (const [, key] of stack.matchAll(/^\s*(?:at )?([\w$.]+)/gm)) {
                const { type, name } = types.get(key) ?? {}
                if (type === Component) return false
                if (!type) continue
                failed.add(type)
                missing.names.add(name || key)
                return true
            }
            return false
        }
        let isPlanned = false
        function recover(error, stack = '') {
            const isNamed = missing.declare(error)
            if (isPlanned) return true
            if (window.$canvasUnanswered?.(error) || attempts > 40) return false
            if (missing.isAllowed() && !isNamed && !leaveOut(stack)) return false
            missing.allow(error)
            isPlanned = true
            attempts++
            setTimeout(() => {
                isPlanned = false
                root.render(h(Preview, { key: attempts, draft: current }))
            })
            return true
        }
        let root
        function openRoot(place) {
            root = createRoot(place, { onUncaughtError: (error) => recover(error) || fail(error) })
        }
        // React 18 gives an error to the window.
        window.$canvasRecover = recover
        // Only a class can catch an error, and get the names of the components around it.
        class Boundary extends React.Component {
            state = { isBroken: false }
            static getDerivedStateFromError() {
                return { isBroken: true }
            }
            componentDidCatch(error, { componentStack }) {
                if (!recover(error, componentStack ?? '')) fail(error)
            }
            render() {
                return this.state.isBroken ? null : this.props.children
            }
        }
        const empty = { array: [], string: '', number: 0, boolean: false }
        // A property that the component cannot do without gets a value of its own type.
        function complete(props) {
            for (const [key, kind] of missing.isAllowed() ? (window.$canvasNeeded?.[shown] ?? []) : []) {
                if (props[key] !== undefined) continue
                missing.names.add(key)
                props[key] = empty[kind] ?? {}
            }
            return props
        }
        const context = { path }
        // The application with the component in it, if the component is the page that it opens.
        let application
        const Draft = React.createContext(null)
        let current
        let configured
        let contexts = new Map()

        function describe(name, definitions, values = {}) {
            return definitions.map((field) => {
                const value = values[field.key] === undefined ? field.initial : values[field.key]
                return {
                    ...field,
                    options: setup?.choices?.[name]?.[field.key] ?? field.options,
                    initial: typeof value === field.kind ? value : undefined,
                    isDefault: values[field.key] === undefined,
                }
            })
        }

        // Preserve the project's own ref, including React 19 callback cleanup.
        const refAsProp = parseInt(React.version) >= 19
        const refs = new Map()
        function hostRef(id, node) {
            const original = refAsProp ? node.props.ref : node.ref
            const attach = canvasRef(id)
            if (!original) return attach
            if (refs.get(id)?.original === original) return refs.get(id).ref
            const ref = (el) => {
                attach(el)
                if (typeof original !== 'function') {
                    original.current = el
                    return
                }
                const cleanup = original(el)
                if (refAsProp && typeof cleanup === 'function')
                    return () => {
                        attach(null)
                        cleanup()
                    }
            }
            refs.set(id, { original, ref })
            return ref
        }

        // The use of a component has no element of its own, so it gets a mark in its props. No wrapper
        // element affects the layout, and a parent can still read the type of its children. A parent
        // can also copy a child with other props. The mark goes along, and no code sees it.
        const mark = Symbol('use')
        function withUse(node, use) {
            return { ...node, props: { ...node.props, [mark]: use } }
        }
        function useOf(fiber) {
            const props = fiber.memoizedProps
            return props && typeof props === 'object' ? props[mark] : undefined
        }
        function valuesOf(props) {
            return Object.entries(props)
                .map(([key, value]) => ({ key, kind: typeof value }))
                .filter(({ kind }) => ['string', 'number', 'boolean'].includes(kind))
        }
        window.$canvasUse = (address, node, name) => {
            return withUse(node, { address, fields: describe(name, valuesOf(node.props), node.props) })
        }
        // The components that the page itself uses.
        const layers = new Map()
        function useLayer(id, node, name, definitions) {
            if (!layers.has(id)) layers.set(id, { address: id })
            const layer = layers.get(id)
            layer.fields = describe(name, definitions ?? valuesOf(node.props), node.props)
            return withUse(node, layer)
        }
        // React has no public link from an element to the components that render it.
        // Without this private one, the layer tree only misses their rows.
        function usesAt(el) {
            const link = Object.keys(el).find((key) => key.startsWith('__reactFiber$'))
            const found = new Set()
            let fiber = el[link]?.return
            while (fiber && !(fiber.stateNode instanceof Element)) {
                const use = useOf(fiber)
                // A component with several root elements keeps the first one.
                if (use && !use.el?.isConnected) use.el = el
                if (use?.el === el) found.add(use)
                fiber = fiber.return
            }
            return Array.from(found, (use) => ({ vm: use, address: use.address }))
        }
        function marksAt(el) {
            const address = el.getAttribute('data-canvas-scope')
            return address ? [...usesAt(el), { vm: el, address }] : usesAt(el)
        }
        function isInside(el, use) {
            const link = Object.keys(el).find((key) => key.startsWith('__reactFiber$'))
            for (let fiber = el[link]; fiber; fiber = fiber.return) {
                if (useOf(fiber) === use) return true
            }
            return false
        }
        function* marksIn(vm) {
            const elements =
                vm instanceof Element
                    ? [vm, ...vm.querySelectorAll('*')]
                    : Array.from(document.body.querySelectorAll('*')).filter((el) => isInside(el, vm))
            for (const el of elements) yield* marksAt(el)
        }

        // Only the layers of the component on the canvas can change here.
        window.useCanvasDraft = (name) => {
            const draft = React.useContext(Draft)
            return name === shown ? draft : null
        }
        window.$canvasNode = (template, node, name, draft, key) => {
            // The application out of sight has no draft.
            if (!draft) return node
            const id = window.$canvasItem(template, key)
            const edits = draft.nested?.[template] ?? {}
            const props = {}
            if (name) return useLayer(id, cloneElement(node, edits), name, window.$canvasFields?.[template])
            const classes = draft.classes?.[template]
            if (classes) props.className = window.$canvasClasses(node.props.className ?? '', classes)
            if (Object.keys(edits).length) {
                props.style = { ...node.props.style }
                for (const [key, value] of Object.entries(edits)) {
                    const property = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
                    props.style[property] = value
                }
            }
            props.ref = hostRef(id, node)
            return cloneElement(node, props)
        }

        function placeholder(item) {
            return h('span', {
                key: item.id,
                'aria-hidden': 'true',
                ref: (el) => {
                    if (el) projectedLayers.set(item.id, { el })
                    else projectedLayers.delete(item.id)
                },
                style: {
                    display: 'inline-block',
                    verticalAlign: 'middle',
                    flex: 'none',
                    width: item.w + 'px',
                    height: item.h + 'px',
                },
            })
        }
        function render(draft) {
            const props = complete({ ...draft.values })
            const text = draft.slots?.default
            const layers = (draft.slotLayers ?? []).filter((item) => item.name === 'default')
            if (layers.length) {
                props.children = [
                    ...layers.filter((item) => item.before).map(placeholder),
                    ...(text ? [text] : []),
                    ...layers.filter((item) => !item.before).map(placeholder),
                ]
            } else if (text !== undefined) props.children = text
            return h(Component, props)
        }
        function Preview({ draft }) {
            React.useLayoutEffect(committed)
            const view = () => application ?? render(draft)
            const content = Array.from(contexts).reduce(
                (child, [{ Provider }, value]) => h(Provider, { value }, child),
                context.wrap ? context.wrap(view) : view(),
            )
            return h(Boundary, null, h(Draft.Provider, { value: draft }, content))
        }
        // React has no public way to read the contexts of a running application. Without this
        // private one, a component only misses the values around it. Without the component on
        // the page, use the values of the whole application.
        function contextsIn(container) {
            const link = Object.keys(container).find((key) => key.startsWith('__reactContainer$'))
            const kind = Symbol.for(refAsProp ? 'react.context' : 'react.provider')
            const found = new Map()
            let place
            function add({ type, memoizedProps }) {
                if (type?.$$typeof !== kind) return
                const context = type._context ?? type
                if (!found.has(context)) found.set(context, memoizedProps.value)
            }
            function visit(fiber) {
                for (let next = fiber; next && !place; next = next.sibling) {
                    if (next.type === Component || next.elementType === Component) place = next
                    else {
                        add(next)
                        visit(next.child)
                    }
                }
            }
            visit(container[link]?.stateNode.current)
            if (place) {
                found.clear()
                for (let parent = place.return; parent; parent = parent.return) add(parent)
            }
            return found
        }
        // A page that breaks without its data also removes the providers around it.
        function withoutPages(node) {
            if (!React.isValidElement(node)) return node
            const { children } = node.props
            return children ? cloneElement(node, undefined, React.Children.map(children, withoutPages)) : null
        }
        // The application shows its page with the draft. Its other parts are not layers.
        window.$canvasInApp = (page) =>
            !isMain ? page : Object.assign((props) => h(Component, { ...props, ...React.useContext(Draft)?.values }), page)
        async function runApplication(show) {
            const quiet = { onUncaughtError() {}, onCaughtError() {}, onRecoverableError() {} }
            let hidden
            const mounted = new Promise((resolve) => {
                window.$canvasCreateRoot = (given) => {
                    const target = given ?? document.createElement('div')
                    target.textContent = ''
                    const own = createRoot(target, quiet)
                    return {
                        unmount: () => own.unmount(),
                        render(tree) {
                            if (start.isRead && start.isOpened) application ??= tree
                            else {
                                hidden ??= { target, tree }
                                own.render(tree)
                            }
                            resolve(target)
                        },
                    }
                }
            })
            openRoot(await window.runProject(start, mounted))
            if (!hidden) return
            async function contextsOf(tree) {
                const target = document.createElement('div')
                createRoot(target, quiet).render(tree)
                await new Promise((resolve) => setTimeout(resolve, 25))
                return contextsIn(target)
            }
            contexts = contextsIn(hidden.target)
            // One part that breaks without its data removes all other parts, so try again without it.
            if (!contexts.size) contexts = await missing.lend(() => contextsOf(hidden.tree))
            if (!contexts.size) contexts = await contextsOf(withoutPages(hidden.tree))
            // An answer from the server can change a value later.
            new MutationObserver(() => {
                const next = contextsIn(hidden.target)
                if (!next.size || Array.from(next).every(([key, value]) => Object.is(contexts.get(key), value)))
                    return
                contexts = next
                show()
            }).observe(hidden.target, { attributes: true, childList: true, characterData: true, subtree: true })
        }

        return {
            fields: describe(isMain ? path.split('/').pop().replace(/\.[jt]sx$/, '') : shown, fields),
            nodeOf: (vm) => (vm instanceof Element ? vm : vm?.el),
            marksAt,
            marksIn,
            takesStyle: ({ vm }) => vm instanceof Element,
            fieldsFor: (vm) => vm.fields,
            beforeMeasure(refs) {
                for (const [id, layer] of layers) {
                    layer.el = undefined
                    refs.delete(id)
                }
                for (const el of document.body.querySelectorAll('*')) {
                    for (const { vm, address } of usesAt(el)) if (layers.has(address)) refs.set(address, vm)
                }
                projected.clear()
                const text = current.slots?.default
                if (!text) return
                // A nested component may display the same label as the entry.
                // Only use the entry's own outlets when locating editable text.
                const matches = Array.from(refs)
                    .filter(([, el]) => el instanceof Element && el.matches('[data-canvas-prop~=children]'))
                    .map(([, el]) => el)
                    .flatMap((el) => Array.from(el.childNodes))
                    .filter((node) => node.nodeType === Node.TEXT_NODE && node.data === text)
                if (matches.length === 1) projected.set('default', { el: matches[0] })
            },
            update(data) {
                current = data
                const mount = () => {
                    if (!root) openRoot(document.getElementById('preview'))
                    root.render(h(Preview, { key: attempts, draft: current }))
                }
                if (!setup && !start) return mount()
                configured ??= Promise.resolve().then(() =>
                    setup ? setup(React, context) : runApplication(mount),
                )
                configured.then(mount).catch(fail)
            },
        }
    })
};
