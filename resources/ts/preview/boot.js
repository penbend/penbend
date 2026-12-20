// Runs inside the preview frame. Only the entry component has canvas refs.
window.mountPreview = function mountPreview(load, css, setup, path) {
    const report = (message) => parent.postMessage({ preview: true, ...message }, '*')
    const fail = (error) => report({ error: String(error?.message || error).slice(0, 250) })
    window.addEventListener('error', (e) => fail(e.message))
    window.addEventListener('unhandledrejection', (e) => fail(e.reason))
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
    try {
        const style = document.createElement('style')
        style.textContent = css
        document.head.append(style)
        const component = load()
        const refs = new Map()
        function computedStyle(el) {
            const s = getComputedStyle(el)
            const values = {}
            for (const name of [
                'padding-top',
                'padding-right',
                'padding-bottom',
                'padding-left',
                'font-size',
                'font-weight',
                'font-family',
                'font-style',
                'letter-spacing',
                'line-height',
                'text-align',
                'text-decoration-line',
                'border-radius',
                'opacity',
                'gap',
                'width',
                'height',
                'display',
                'direction',
                'flex-direction',
                'flex-wrap',
                'grid-template-columns',
                'justify-content',
                'align-items',
            ])
                values[name] = s.getPropertyValue(name)
            values.color = s.color
            values['background-color'] = s.backgroundColor
            return values
        }
        function spacingUnit(el) {
            const raw = getComputedStyle(el).getPropertyValue('--spacing').trim()
            if (/^[.\d]+px$/.test(raw)) return parseFloat(raw)
            if (/^[.\d]+rem$/.test(raw))
                return parseFloat(raw) * parseFloat(getComputedStyle(document.documentElement).fontSize)
        }
        function nodeOf(vm) {
            return vm instanceof HTMLElement ? vm : vm?.$el
        }
        const callbacks = new Map()
        const nested = Vue.shallowRef({})
        const classes = Vue.shallowRef({})
        let texts = {}
        const slotTexts = Vue.shallowRef({})
        const pageLabels = new Map()
        // Locate a caller-supplied label in the rendered child, even when a
        // design system wraps it. Ambiguous text stays editable in the inspector.
        function labelNode(el, id, key) {
            const labels = pageLabels.get(id)
            const value = labels?.get(key)
            if (!value || [...labels.values()].filter((v) => v === value).length !== 1) return
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
            let match
            while (walker.nextNode()) {
                const n = walker.currentNode
                if (n.data.trim() !== value) continue
                if (match) return
                match = n
            }
            return match
        }
        // Track the actual text VNodes supplied by this instance. Matching by label
        // alone would confuse equal text in two different slots.
        let suppliedSlots = {}
        const projected = new Map()
        // The sandbox lays out a measured box for each canvas layer. The editor
        // draws the live, editable subtree at the resulting location.
        let slotLayers = []
        let measureSlots = false
        let measureComponent = false
        // Keep preview sizing outside the observed Vue subtree. Natural size
        // measurements must not trigger another mutation and measurement.
        const sizing = document.createElement('style')
        document.head.append(sizing)
        const naturalSizing = document.createElement('style')
        naturalSizing.textContent = '#preview > :only-child {width:max-content!important}'
        document.head.append(naturalSizing)
        naturalSizing.disabled = true
        const projectedLayers = new Map()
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
        function layerBoxes() {
            return Array.from(projectedLayers).flatMap(([id, vnode]) => {
                const el = vnode.el
                if (!el?.isConnected || getComputedStyle(el).visibility !== 'visible') return []
                const { x, y, width: w, height: h } = el.getBoundingClientRect()
                return w && h ? [{ id, x, y, w, h, color: getComputedStyle(el).color }] : []
            })
        }
        // Follow the root at the actual canvas width, including line wrapping.
        // Never feed document.scrollHeight back into the iframe: it cannot shrink.
        let lastWidth, lastHeight, lastViewport
        let feedback = 0
        function componentSize() {
            if (!measureComponent) return {}
            const roots = document.getElementById('preview').children
            if (roots.length !== 1) return {}
            const el = roots[0]
            const height = Math.ceil(el.getBoundingClientRect().bottom)
            // Bound resize feedback for viewport-relative rules like calc(100vh + 8px).
            if (innerWidth !== lastWidth || innerHeight === lastViewport || height === innerHeight)
                feedback = 0
            else if (innerHeight === lastHeight) feedback++
            lastWidth = innerWidth
            lastViewport = innerHeight
            if (feedback > 2) return { componentHeight: lastHeight }
            lastHeight = height
            return { componentHeight: height }
        }
        function inlineSize() {
            if (!measureSlots || compare) return {}
            const roots = document.getElementById('preview').children
            const el = roots.length === 1 && roots[0]
            if (!el || !getComputedStyle(el).display.startsWith('inline')) return {}
            sizing.disabled = true
            naturalSizing.disabled = false
            const natural = el.getBoundingClientRect()
            naturalSizing.disabled = true
            sizing.disabled = false
            return { inlineWidth: Math.ceil(natural.width) }
        }
        function slotBoxes() {
            return Array.from(projected).flatMap(([name, vnode]) => {
                const text = vnode.el
                if (!text?.isConnected || !text.parentElement || text.nodeType !== Node.TEXT_NODE)
                    return []
                if (getComputedStyle(text.parentElement).visibility !== 'visible') return []
                const range = document.createRange()
                range.selectNodeContents(text)
                const { x, y, width: w, height: h } = range.getBoundingClientRect()
                const style = getComputedStyle(text.parentElement)
                return [
                    {
                        key: name,
                        value: text.data,
                        x,
                        y,
                        w,
                        h,
                        size: parseFloat(style.fontSize),
                        weight: parseInt(style.fontWeight),
                    },
                ]
            })
        }
        const originals = new WeakMap()
        function textBox(el, key) {
            const nodes = Array.from(el.childNodes).filter(
                (n) => n.nodeType === Node.TEXT_NODE && n.data.trim(),
            )
            if (nodes.length !== 1) return []
            return textBounds(nodes[0], key)
        }
        function textBounds(node, key) {
            const el = node.parentElement
            if (!el || getComputedStyle(el).visibility !== 'visible') return []
            const range = document.createRange()
            range.selectNodeContents(node)
            const { x, y, width: w, height: h } = range.getBoundingClientRect()
            const s = getComputedStyle(el)
            return [
                {
                    x,
                    y,
                    w,
                    h,
                    key,
                    value: node.data.trim(),
                    size: parseFloat(s.fontSize),
                    weight: parseInt(s.fontWeight),
                },
            ]
        }
        // Replace just the text node for the duration of a gesture. Its parent
        // still lays out the text, icons and other siblings using the project's CSS.
        function textNode(target) {
            if (target.scope === 'slot') return projected.get(target.key)?.el
            const el = nodeOf(refs.get(target.id))
            if (!(el instanceof Element)) return
            if (target.scope === 'literal' && pageLabels.has(target.id))
                return labelNode(el, target.id, target.key)
            const labels =
                target.scope === 'nested'
                    ? [el, ...el.querySelectorAll('[data-canvas-prop]')].filter(
                          (n) => n.getAttribute('data-canvas-prop') === target.key,
                      )
                    : [el]
            const nodes = labels
                .flatMap((label) => Array.from(label.childNodes))
                .filter((n) => n.nodeType === Node.TEXT_NODE && n.data.trim() === target.value)
            if (nodes.length < 2) return nodes[0]
            // A single prop may be rendered in multiple places in a component.
            return nodes.find((n) => {
                const range = document.createRange()
                range.selectNodeContents(n)
                const { x, y } = range.getBoundingClientRect()
                return Math.abs(x - target.x) < 2 && Math.abs(y - target.y) < 2
            })
        }
        let endText
        function editInPlace(target, port) {
            endText?.()
            const original = textNode(target)
            if (!original?.isConnected || original.data.trim() !== target.value) {
                port.postMessage({ action: 'cancel' })
                port.close()
                return
            }
            const editor = document.createElement('span')
            editor.contentEditable = 'plaintext-only'
            editor.setAttribute('role', 'textbox')
            editor.setAttribute('aria-label', 'Edit ' + target.label)
            editor.spellcheck = false
            editor.style.cssText =
                'all:unset;display:inline;white-space:pre-wrap;outline:none;cursor:text;user-select:text;-webkit-user-select:text;pointer-events:auto;caret-color:currentColor;min-width:1px'
            if (getComputedStyle(original.parentElement).whiteSpace === 'nowrap')
                editor.style.whiteSpace = 'pre'
            editor.textContent = target.value
            original.replaceWith(editor)
            const capture = new AbortController()
            const options = { capture: true, signal: capture.signal }
            const send = (action) => port.postMessage({ action, value: editor.textContent })
            endText = (action = 'cancel') => {
                if (action) send(action)
                endText = undefined
                capture.abort()
                editor.replaceWith(original)
                port.close()
                measure()
            }
            function done(commit) {
                endText(commit ? 'commit' : 'cancel')
            }
            port.onmessage = () => done(true)
            window.addEventListener(
                'pointerdown',
                (e) => {
                    e.stopImmediatePropagation()
                    if (!editor.contains(e.target)) {
                        e.preventDefault()
                        done(true)
                    }
                },
                options,
            )
            window.addEventListener(
                'click',
                (e) => {
                    e.stopImmediatePropagation()
                    e.preventDefault()
                },
                options,
            )
            window.addEventListener(
                'keydown',
                (e) => {
                    e.stopImmediatePropagation()
                    if (e.isComposing) return
                    if (['Enter', 'Escape', 'Tab'].includes(e.key)) {
                        e.preventDefault()
                        done(e.key !== 'Escape')
                    }
                },
                options,
            )
            editor.addEventListener(
                'beforeinput',
                (e) => {
                    if (e.isComposing) return
                    if (['insertLineBreak', 'insertParagraph'].includes(e.inputType)) {
                        e.preventDefault()
                        done(true)
                    } else if (
                        e.data &&
                        (e.data.length +
                            editor.textContent.length -
                            window.getSelection().toString().length >
                            2000 ||
                            /[\0\n\r]/.test(e.data))
                    )
                        e.preventDefault()
                },
                options,
            )
            editor.addEventListener(
                'input',
                () => {
                    send('input')
                    measure()
                },
                options,
            )
            editor.addEventListener('blur', () => done(true), options)
            editor.focus({ preventScroll: true })
            const range = document.createRange()
            range.selectNodeContents(editor)
            const selection = window.getSelection()
            selection.removeAllRanges()
            selection.addRange(range)
        }
        let queries = []
        let pending = false
        function measure() {
            if (pending) return
            pending = true
            requestAnimationFrame(() => {
                pending = false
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
                const sites = []
                for (const [id, vm] of refs) {
                    const el = nodeOf(vm)
                    if (!el?.getBoundingClientRect || !el.isConnected) continue
                    const { x, y, width: w, height: h } = el.getBoundingClientRect()
                    if (!w || !h) continue
                    const box = { id, x, y, w, h }
                    if (vm instanceof HTMLElement || el.getAttribute('data-canvas-root') === id) {
                        sites.push({
                            ...box,
                            texts: textBox(el),
                            style: computedStyle(el),
                            spacing: spacingUnit(el),
                            label: el.childElementCount ? '' : el.textContent.trim().slice(0, 44),
                        })
                    } else {
                        const labels = [el, ...el.querySelectorAll('[data-canvas-prop]')].flatMap(
                            (label) => {
                                const key = label.getAttribute('data-canvas-prop')
                                if (!key || typeof vm.$props?.[key] !== 'string') return []
                                return textBox(label, key).filter(
                                    (hit) => hit.value === vm.$props[key].trim(),
                                )
                            },
                        )
                        for (const key of pageLabels.get(id)?.keys() ?? []) {
                            const text = labelNode(el, id, key)
                            if (text) labels.push(...textBounds(text, key))
                        }
                        sites.push({
                            ...box,
                            fields: describe(vm.$options.props, vm.$props, vm.$options.__name),
                            texts: labels,
                            label: el.textContent.trim().slice(0, 44),
                        })
                    }
                }
                if (compare) {
                    const impact = Array.from(
                        document.querySelectorAll('[data-penbend-impact]'),
                    ).flatMap((el) => {
                        const { width, height } = el.getBoundingClientRect()
                        if (!width || !height || getComputedStyle(el).visibility !== 'visible') return []
                        if (
                            el.checkVisibility &&
                            !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
                        )
                            return []
                        return [true]
                    }).length
                    report({
                        impact,
                        ...componentSize(),
                        height: document.documentElement.scrollHeight,
                        overflow: document.documentElement.scrollWidth > innerWidth,
                    })
                } else
                    report({
                        sites,
                        slotHits: slotBoxes(),
                        slotBoxes: layerBoxes(),
                        ...componentSize(),
                        ...inlineSize(),
                        media: Object.fromEntries(
                            queries.map((query) => [query, matchMedia(query).matches]),
                        ),
                        overflow: document.documentElement.scrollWidth > innerWidth,
                    })
            })
        }
        const observer = new ResizeObserver(measure)
        function canvasRef(id) {
            if (!callbacks.has(id))
                callbacks.set(id, (vm) => {
                    const old = refs.get(id)
                    if (nodeOf(old) instanceof Element) observer.unobserve(nodeOf(old))
                    if (nodeOf(vm) instanceof Element) {
                        refs.set(id, vm)
                        observer.observe(nodeOf(vm))
                    } else refs.delete(id)
                    measure()
                })
            return callbacks.get(id)
        }
        window.addEventListener('resize', measure)
        let compare = false
        let current
        let overrides = []
        window.addEventListener('message', (e) => {
            if (e.source !== parent) return
            if (e.data?.action === 'edit-text' && e.ports[0]) return editInPlace(e.data, e.ports[0])
            if (e.data?.action === 'end-text') return endText?.(null)
            if (e.data?.action !== 'props') return
            endText?.()
            if (e.data.compare && !compare) {
                compare = true
                document.documentElement.style.overflow = 'auto'
                document.documentElement.style.scrollbarWidth = 'none'
                observer.observe(document.getElementById('preview'))
                new MutationObserver(measure).observe(document.getElementById('preview'), {
                    subtree: true,
                    attributes: true,
                    childList: true,
                })
            }
            queries = e.data.media || []
            // Projected icons using currentColor inherit from their actual place in the slot.
            document.getElementById('preview').style.color = e.data.slotColor ?? ''
            sizing.textContent =
                '#preview > :only-child {' +
                (e.data.fillWidth ? 'width:100%;' : '') +
                (e.data.fillHeight ? 'height:100vh;' : '') +
                '}'
            measureSlots = e.data.measureSlots
            measureComponent = e.data.measureComponent
            if (measureComponent) observer.observe(document.getElementById('preview'))
            slotLayers = e.data.slotLayers ?? []
            suppliedSlots = { ...e.data.slots }
            const next = e.data.values
            nested.value = e.data.nested || {}
            classes.value = e.data.classes || {}
            texts = e.data.texts || {}
            slotTexts.value = texts
            const root = document.documentElement.style
            for (const name of overrides) root.removeProperty(name)
            overrides = Object.keys(e.data.colors || {})
            for (const name of overrides) root.setProperty(name, e.data.colors[name])
            if (current) {
                current.value = next
                Vue.nextTick(measure)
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
            app.config.globalProperties.$canvasRef = canvasRef
            app.config.globalProperties.$canvasClass = (id, initial) => classes.value[id] ?? initial
            app.config.errorHandler = fail
            const mount = () => {
                app.mount('#preview')
                if (e.data.measureOnly) {
                    // Inline controls can be far smaller than the default preview viewport.
                    Vue.nextTick(() => {
                        const roots = document.getElementById('preview').children
                        const rect = roots.length === 1 && roots[0].getBoundingClientRect()
                        report({ measured: true, w: rect?.right, h: rect?.bottom })
                    })
                } else Vue.nextTick(measure)
            }
            if (setup)
                Promise.resolve()
                    .then(() => setup(app, context))
                    .then(mount)
                    .catch(fail)
            else mount()
        })
        report({
            fields: describe(component.props, undefined, component.__name),
        })
    } catch (error) {
        fail(error)
    }
};
