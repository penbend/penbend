// Both sandbox renderers report the same canvas geometry and handle the
// same edit gestures. Only rendering and resolving live refs are framework-specific.
window.startCanvas = function startCanvas(createRenderer) {
    const report = (message) => parent.postMessage({ preview: true, ...message }, '*')
    const fail = (error) => {
        const missing = window.$canvasMissing?.join(', ')
        const hint = missing ? ' Check ' + missing.slice(0, 75) + ' in penbend.preview.ts.' : ''
        report({ error: String(error?.message || error).slice(0, 250 - hint.length) + hint })
    }
    window.addEventListener('error', (e) => fail(e.message))
    window.addEventListener('unhandledrejection', (e) => fail(e.reason))
    try {
        const refs = new Map()
        // The same key follows a row through filtering and reordering.
        window.$canvasItem = (id, key) => {
            if (typeof key !== 'string' && typeof key !== 'number') return id
            const prefix = typeof key === 'number' ? 'n' : 's'
            return id + '~' + prefix + encodeURIComponent(String(key).toWellFormed())
        }
        function computedStyle(el) {
            const s = getComputedStyle(el)
            const values = {}
            for (const name of [
                'margin-top',
                'margin-right',
                'margin-bottom',
                'margin-left',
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
        // Use the browser's cascade for specificity, layers, media and !important.
        // Mark only matching rules in this sandbox, never the DOM or inline styles.
        // Removing the private markers synchronously keeps them out of future reads.
        function inspectCascade(el, parent, style) {
            const prefix = '--penbend-inspect-' + Math.random().toString(36).slice(2) + '-'
            const markers = new Map()
            const cleanup = []
            const entries = []
            const vertical = style.writingMode.startsWith('vertical')
            const inline = vertical ? ['top', 'bottom'] : ['left', 'right']
            const blockStart = style.writingMode === 'vertical-rl' ? 'right' : 'left'
            if (style.direction === 'rtl') {
                inline.reverse()
            }
            const logical = {
                'inline-start': inline[0],
                'inline-end': inline[1],
                'block-start': vertical ? blockStart : 'top',
                'block-end': vertical ? (blockStart === 'right' ? 'left' : 'right') : 'bottom',
            }

            // CSSOM enumerates longhands. Present the shorthand once if it
            // supplies more than one edge, including rules with var() values.
            function declaration(block, name) {
                const group = name.split('-')[0]
                if (group === 'border') {
                    const edge = name.slice(0, -6)
                    return ['border-width', name, edge, 'border'].find(key => block.getPropertyValue(key))
                }
                if (block.getPropertyValue(group)) {
                    return group
                }
                const axis = name.replace(/-(start|end)$/, '')
                return block.getPropertyValue(axis) ? axis : name
            }

            const controls = new Set([
                'width', 'height', 'display', 'flex-direction', 'flex-wrap',
                'align-items', 'justify-content', 'grid-template-columns',
                'font-size', 'font-weight', 'color', 'background-color',
            ])

            function record(selector, block, fromParent, layered = false) {
                const groups = new Map()
                for (const name of Array.from(block)) {
                    const gap = name === 'row-gap' || name === 'column-gap'
                    const spacing = gap || /^(?:margin-|padding-|border-.+-width$|min-height$)/.test(name)
                    if (fromParent && !gap) {
                        continue
                    }
                    if (!spacing && !controls.has(name) && !/^border-.+-radius$/.test(name)) {
                        continue
                    }
                    const property = spacing ? (gap && block.gap ? 'gap' : declaration(block, name)) : name
                    if (!property || !block.getPropertyValue(property)) {
                        continue
                    }
                    if (!groups.has(property)) {
                        const priority = block.getPropertyPriority(property)
                        const value = block.getPropertyValue(property) + (priority ? ' !important' : '')
                        groups.set(property, entries.length)
                        entries.push({ selector, property, value, fromParent, priority, spacing, layered })
                    }
                    const index = groups.get(property)
                    const physical = name.replace(/(inline|block)-(start|end)/, edge => logical[edge])
                    const key = prefix + (fromParent ? 'parent-' : '') + physical
                    if (!markers.has(key)) {
                        markers.set(key, { fromParent })
                    }
                    if (selector) {
                        block.setProperty(key, String(index), entries[index].priority)
                        cleanup.push([block, key])
                    } else {
                        markers.get(key).inline = index
                    }
                }
            }

            function collect(list, layered = false) {
                for (const rule of list) {
                    if (rule instanceof CSSStyleRule) {
                        const selector = rule.selectorText
                        if (el.matches(selector)) {
                            record(selector, rule.style, false, layered)
                        }
                        if (parent && parent.matches(selector)) {
                            record(selector, rule.style, true)
                        }
                    } else if (rule.cssRules) {
                        collect(rule.cssRules, layered || rule instanceof CSSLayerBlockRule)
                    }
                }
            }

            function controlName(key) {
                const name = key.slice(prefix.length)
                if (name.startsWith('padding-')) {
                    return 'padding'
                }
                if (name === 'row-gap' || name === 'column-gap') {
                    return 'gap'
                }
                if (name === 'width' || name === 'height') {
                    return name
                }
            }

            const winners = new Set()
            const protectedProperties = new Set()
            const importantProperties = new Set()
            const stylesheetProperties = new Set()
            try {
                for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
                    if (!sheet.disabled) {
                        try {
                            collect(sheet.cssRules)
                        } catch {
                            // Cross-origin styles still contribute to computed values.
                        }
                    }
                }
                if (parent) {
                    record('', parent.style, true)
                }
                record('', el.style, false)
                const outer = parent && getComputedStyle(parent)
                for (const [key, { fromParent, inline }] of markers) {
                    const source = fromParent ? outer : style
                    const winner = entries[parseInt(source.getPropertyValue(key), 10)]
                    const control = controlName(key)
                    if (winner?.priority && !winner.fromParent) {
                        const physical = key.slice(prefix.length)
                        const property = /^border-.+-radius$/.test(physical) ? 'border-radius' : physical
                        importantProperties.add(control ?? property)
                    }
                    if (inline !== undefined && (!winner?.priority || entries[inline].priority)) {
                        winners.add(entries[inline])
                        protectedProperties.add(control)
                    } else if (winner) {
                        winners.add(winner)
                        // Normal unlayered rules beat Tailwind's utilities layer.
                        // Inline styles and explicit !important stay in control.
                        const previewingOverride = winner.priority && winner.selector.endsWith('!')
                        if (winner.priority && !previewingOverride) {
                            protectedProperties.add(control)
                        } else if (control && (!winner.layered || previewingOverride)) {
                            stylesheetProperties.add(control)
                        }
                    }
                }
            } finally {
                for (const [block, key] of cleanup) {
                    block.removeProperty(key)
                }
            }
            for (const entry of winners) {
                // Leave complex selector lists such as :where(.a, .b) intact.
                if (entry.selector.includes(',') && !entry.selector.includes('(') && !entry.selector.includes('[') && !entry.selector.includes('\\')) {
                    const target = entry.fromParent ? parent : el
                    entry.selector = entry.selector.split(',').filter(part => target.matches(part)).join(',').trim()
                }
            }
            const selectors = new Map(Array.from(el.classList, name => ['.' + CSS.escape(name), name]))
            const overriddenClasses = new Set()
            for (const entry of entries) {
                const name = selectors.get(entry.selector)
                if (name && !entry.fromParent && !winners.has(entry)) {
                    overriddenClasses.add(name)
                }
            }
            for (const property of protectedProperties) {
                stylesheetProperties.delete(property)
            }
            // A base ! would also suppress responsive, state and axis utilities.
            for (const token of el.classList) {
                const base = token.split(':').at(-1)
                if (/^!?p[trblxyse]-/.test(base)) {
                    stylesheetProperties.delete('padding')
                }
                if (base === token) {
                    continue
                }
                if (/^!?p-/.test(base)) {
                    stylesheetProperties.delete('padding')
                }
                if (/^!?gap-/.test(base)) {
                    stylesheetProperties.delete('gap')
                }
                if (/^!?w-/.test(base)) {
                    stylesheetProperties.delete('width')
                }
                if (/^!?h-/.test(base)) {
                    stylesheetProperties.delete('height')
                }
            }
            const rules = Array.from(winners).filter(entry => entry.spacing).reverse()
            return {
                rules,
                overriddenClasses: Array.from(overriddenClasses),
                stylesheetProperties: Array.from(stylesheetProperties),
                importantProperties: Array.from(importantProperties),
            }
        }

        function inspectBox(id) {
            const vm = refs.get(id)
            const el = vm && nodeOf(vm)
            if (!el?.isConnected || renderer.isFragment?.(vm)) {
                return
            }

            const style = getComputedStyle(el)
            const parent = el.parentElement
            const outer = parent && getComputedStyle(parent)
            const sides = ['top', 'right', 'bottom', 'left']

            function edges(name, suffix = '') {
                return sides.map(side => parseFloat(style.getPropertyValue(name + '-' + side + suffix)) || 0)
            }

            const padding = edges('padding')
            const border = edges('border', '-width')

            function content(axis, start, end) {
                const size = parseFloat(style[axis])
                const inset = padding[start] + padding[end] + border[start] + border[end]
                if (!Number.isFinite(size)) {
                    return Math.max(0, el.getBoundingClientRect()[axis] - inset)
                }
                return Math.max(0, style.boxSizing === 'border-box' ? size - inset : size)
            }

            const parentLayout = outer && /flex|grid/.test(outer.display)
            const { rules, overriddenClasses, stylesheetProperties, importantProperties } = inspectCascade(el, parentLayout ? parent : null, style)
            return {
                tag: el.localName,
                margin: edges('margin'),
                padding,
                border,
                width: content('width', 1, 3),
                height: content('height', 0, 2),
                gap: /flex|grid/.test(style.display) ? style.gap : '',
                minHeight: style.minHeight,
                parentGap: parentLayout ? outer.gap : '',
                overriddenClasses,
                stylesheetProperties,
                importantProperties,
                rules: rules.slice(-60),
            }
        }
        function spacingUnit(el) {
            const raw = getComputedStyle(el).getPropertyValue('--spacing').trim()
            if (/^[.\d]+px$/.test(raw)) return parseFloat(raw)
            if (/^[.\d]+rem$/.test(raw))
                return parseFloat(raw) * parseFloat(getComputedStyle(document.documentElement).fontSize)
        }
        const callbacks = new Map()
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
        const projected = new Map()
        // The sandbox lays out a measured box for each canvas layer. The editor
        // draws the live, editable subtree at the resulting location.
        let measureSlots = false
        let measureComponent = false
        // Keep preview sizing outside the observed subtree. Natural size
        // measurements must not trigger another mutation and measurement.
        const sizing = document.createElement('style')
        document.head.append(sizing)
        const naturalSizing = document.createElement('style')
        naturalSizing.textContent = '#preview > :only-child {width:max-content!important}'
        document.head.append(naturalSizing)
        naturalSizing.disabled = true
        const projectedLayers = new Map()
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
        function componentLabel(el) {
            const direct = Array.from(el.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.data.trim())
            const label = direct?.data || el.querySelector('strong')?.textContent ||
                el.getAttribute('aria-label') || el.textContent
            return label.trim().slice(0, 44)
        }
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
        const renderer = createRenderer({
            canvasRef, fail, committed, pageLabels, projected, projectedLayers,
        })
        const { nodeOf } = renderer
        let queries = []
        let pending = false
        let ready = false
        let measureOnly = false
        function committed() {
            if (measureOnly) {
                const roots = document.getElementById('preview').children
                const rect = roots.length === 1 && roots[0].getBoundingClientRect()
                report({ measured: true, w: rect?.right, h: rect?.bottom })
            } else {
                ready = true
                measure()
            }
        }
        function measure() {
            if (!ready || pending) return
            pending = true
            requestAnimationFrame(() => {
                pending = false
                if (!ready) return
                renderer.beforeMeasure?.(refs)
                const sites = []
                // A keyed reorder can move DOM nodes without reattaching refs.
                const rows = []
                for (const [id, vm] of refs) {
                    const el = nodeOf(vm)
                    if (!el?.getBoundingClientRect || !el.isConnected) continue
                    const { x, y, width: w, height: h } = renderer.boundsFor?.(vm, el) ?? el.getBoundingClientRect()
                    if (!w || !h) continue
                    if (id.includes('~')) rows.push({ el, index: sites.length })
                    const box = { id, x, y, w, h }
                    const fields = renderer.fieldsFor(vm, id)
                    if (!fields) {
                        sites.push({
                            ...box,
                            texts: textBox(el, id.includes('~') ? '$item' : undefined),
                            classes: el.getAttribute('class')?.slice(0, 512),
                            style: computedStyle(el),
                            spacing: spacingUnit(el),
                            label: el.childElementCount ? '' : el.textContent.trim().slice(0, 44),
                        })
                    } else {
                        const labels = [el, ...el.querySelectorAll('[data-canvas-prop]')].flatMap(
                            (label) => {
                                const key = label.getAttribute('data-canvas-prop')
                                const field = fields.find((f) => f.key === key)
                                if (typeof field?.initial !== 'string') return []
                                return textBox(label, key).filter(
                                    (hit) => hit.value === field.initial.trim(),
                                )
                            },
                        )
                        if (id.includes('~')) labels.push(...textBox(el, '$item'))
                        for (const key of pageLabels.get(id)?.keys() ?? []) {
                            const text = labelNode(el, id, key)
                            if (text) labels.push(...textBounds(text, key))
                        }
                        sites.push({
                            ...box,
                            fields,
                            texts: labels,
                            label: componentLabel(el),
                        })
                    }
                }
                if (rows.length > 1) {
                    const sorted = rows.slice().sort((a, b) => {
                        const relation = a.el.compareDocumentPosition(b.el)
                        if (relation & Node.DOCUMENT_POSITION_FOLLOWING) return -1
                        if (relation & Node.DOCUMENT_POSITION_PRECEDING) return 1
                        return 0
                    })
                    const order = sorted.map(row => sites[row.index])
                    rows.forEach((row, i) => { sites[row.index] = order[i] })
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
        let overrides = []
        window.addEventListener('message', (e) => {
            if (e.source !== parent) return
            if (e.data?.action === 'inspect-box' && e.ports[0]) {
                e.ports[0].postMessage(inspectBox(e.data.id))
                e.ports[0].close()
                return
            }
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
            const root = document.documentElement.style
            for (const name of overrides) root.removeProperty(name)
            overrides = Object.keys(e.data.colors || {}).filter((key) => key.startsWith('--'))
            for (const name of overrides) root.setProperty(name, e.data.colors[name])
            ready = false
            measureOnly = e.data.measureOnly
            renderer.update(e.data)
        })
        report({ fields: renderer.fields })
    } catch (error) {
        fail(error)
    }
};
