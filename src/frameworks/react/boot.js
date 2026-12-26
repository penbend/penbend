// Bundled with the project's own React runtime. The instrumented JSX only
// runs inside this frame and never changes the component files on disk.
window.mountReact = function (Component, React, createRoot, fields, setup, path, start) {
    window.startCanvas(({ canvasRef, fail, committed, projected, projectedLayers }) => {
        const { createElement: h, cloneElement } = React
        const container = document.getElementById('preview')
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
        const root = createRoot(container, { onUncaughtError: (error) => recover(error) || fail(error) })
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
            for (const [key, kind] of missing.isAllowed() ? (window.$canvasNeeded ?? []) : []) {
                if (props[key] !== undefined) continue
                missing.names.add(key)
                props[key] = empty[kind] ?? {}
            }
            return props
        }
        const context = { path }
        const Site = React.createContext(null)
        const Draft = React.createContext(null)
        const components = new Map()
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

        // The child's instrumented DOM root consumes its caller's site ID.
        // No wrapper element affects flex/grid layout or child selectors.
        window.$canvasRoot = (node) =>
            h(Site.Consumer, null, (id) => {
                if (!id || typeof node.type !== 'string') return node
                const element = cloneElement(node, { ref: hostRef(id, node) })
                return h(Site.Provider, { value: null }, element)
            })

        // Remember where the code of an opened component uses another component.
        const uses = new WeakMap()
        window.$canvasUse = (address, node, name) => {
            const fields = Object.entries(node.props)
                .map(([key, value]) => ({ key, kind: typeof value }))
                .filter(({ kind }) => ['string', 'number', 'boolean'].includes(kind))
            uses.set(node.props, { address, fields: describe(name, fields, node.props) })
            return node
        }
        // React has no public link from an element to the components that render it.
        // Without this private one, the layer tree only misses their rows.
        function usesAt(el) {
            const link = Object.keys(el).find((key) => key.startsWith('__reactFiber$'))
            const found = new Set()
            let fiber = el[link]?.return
            while (fiber && !(fiber.stateNode instanceof Element)) {
                const use = uses.get(fiber.memoizedProps)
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
                if (uses.get(fiber.memoizedProps) === use) return true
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

        window.useCanvasDraft = () => React.useContext(Draft)
        window.$canvasNode = (template, node, name, draft, key) => {
            // The application out of sight has no draft.
            if (!draft) return node
            const id = window.$canvasItem(template, key)
            const edits = draft.nested?.[template] ?? {}
            const props = {}
            if (name) {
                const child = cloneElement(node, edits)
                const definitions = window.$canvasFields?.[template]
                // Unresolved imports, e.g. third-party controls, may depend
                // on their parent's ability to inspect their element type.
                if (!Array.isArray(definitions)) return child
                components.set(id, describe(name, definitions, child.props))
                return h(Site.Provider, { key: node.key ?? undefined, value: id }, child)
            }
            if (draft.classes?.[template] !== undefined) props.className = draft.classes[template]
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
            const view = () => render(draft)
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
        async function runApplication(show) {
            const quiet = { onUncaughtError() {}, onCaughtError() {}, onRecoverableError() {} }
            let application
            const mounted = new Promise((resolve) => {
                window.$canvasCreateRoot = (target) => {
                    target.textContent = ''
                    const own = createRoot(target, quiet)
                    return {
                        unmount: () => own.unmount(),
                        render(tree) {
                            application ??= { target, tree }
                            own.render(tree)
                            resolve(target)
                        },
                    }
                }
            })
            await window.runProject(start, mounted)
            if (!application) return
            contexts = contextsIn(application.target)
            if (!contexts.size) {
                const target = document.createElement('div')
                createRoot(target, quiet).render(withoutPages(application.tree))
                await new Promise((resolve) => setTimeout(resolve, 25))
                contexts = contextsIn(target)
            }
            // An answer from the server can change a value later.
            new MutationObserver(() => {
                const next = contextsIn(application.target)
                if (!next.size || Array.from(next).every(([key, value]) => Object.is(contexts.get(key), value)))
                    return
                contexts = next
                show()
            }).observe(application.target, { attributes: true, childList: true, characterData: true, subtree: true })
        }

        return {
            fields: describe(path.split('/').pop().replace(/\.[jt]sx$/, ''), fields),
            nodeOf: (vm) => (vm instanceof Element ? vm : vm?.el),
            marksAt,
            marksIn,
            takesStyle: ({ vm }) => vm instanceof Element,
            fieldsFor: (vm, id) => vm.fields ?? components.get(id),
            beforeMeasure(refs) {
                projected.clear()
                const text = current.slots?.default
                if (!text) return
                // A nested component may display the same label as the entry.
                // Only use the entry's own outlets when locating editable text.
                const matches = Array.from(refs)
                    .filter(([id, el]) => !components.has(id) && el.matches('[data-canvas-prop~=children]'))
                    .map(([, el]) => el)
                    .flatMap((el) => Array.from(el.childNodes))
                    .filter((node) => node.nodeType === Node.TEXT_NODE && node.data === text)
                if (matches.length === 1) projected.set('default', { el: matches[0] })
            },
            update(data) {
                current = data
                const mount = () => root.render(h(Preview, { key: attempts, draft: current }))
                if (!setup && !start) return mount()
                configured ??= Promise.resolve().then(() =>
                    setup ? setup(React, context) : runApplication(mount),
                )
                configured.then(mount).catch(fail)
            },
        }
    })
};
