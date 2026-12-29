/* global measuredProperties */
// sandboxBoot injects the editor's property list into this script's scope.
// Both sandbox renderers report the same canvas geometry and handle the
// same edit gestures. Only rendering and resolving live refs are framework-specific.
window.startCanvas = function startCanvas(createRenderer) {
    const report = (message) => parent.postMessage({ preview: true, ...message }, '*')
    const empty = () => {
        const { childElementCount, textContent } = document.getElementById('preview')
        return !childElementCount && !textContent.trim()
    }
    // Without a text, a picture or a color, a person sees nothing.
    const isBlank = () => {
        const isClear = (color) => color === 'transparent' || /^rgba\(.+, 0\)$/.test(color)
        const shows = (element) => {
            const { width, height } = element.getBoundingClientRect()
            if (width < 2 || height < 2) return false
            const style = getComputedStyle(element)
            return (
                element.matches('img, svg, video, canvas, input, select, textarea') ||
                !isClear(style.backgroundColor) ||
                style.backgroundImage !== 'none' ||
                style.boxShadow !== 'none' ||
                (parseFloat(style.borderTopWidth) > 0 && !isClear(style.borderTopColor)) ||
                (parseFloat(style.borderBottomWidth) > 0 && !isClear(style.borderBottomColor))
            )
        }
        const elements = document.querySelectorAll('#preview *, body > :not(#preview, script, style, [data-canvas-hidden]) *')
        return !document.body.innerText.trim() && !Array.from(elements).some(shows)
    }
    // Name what is missing. The error of a package can be only a number.
    const explain = ({ names, reason }) => {
        const text = String(reason?.message || reason)
        const known = names.size && 'Nothing shows without ' + Array.from(names).slice(0, 5).join(', ') + '.'
        return [known, (!known || /[a-z]/i.test(text)) && text].filter(Boolean).join(' ')
    }
    const fail = (error) => {
        const missing = window.$canvasUnanswered?.(error)
        if (!missing) return report({ error: String(error?.message || error).slice(0, 250) })
        setTimeout(() => {
            if (empty()) report({ error: 'Add sample data for ' + missing.slice(0, 200) + '.' })
        })
    }
    // One part of a page can miss its data. Show the rest, and say what is missing.
    // The first error is the cause. A template without its setup only gives more errors.
    const failures = new Set()
    let cause
    const failPart = (error) => {
        if (window.$canvasUnanswered?.(error)) return fail(error)
        failures.add(String(error?.message || error).slice(0, 250))
        cause ??= error
        setTimeout(() => {
            if (empty()) fail(cause)
            else report({ failures: Array.from(failures).slice(0, 5) })
        }, 50)
    }
    // Only an empty preview tells that the error is not from the application out of sight.
    const failOutside = (error) => {
        if (window.$canvasStartFailed) window.$canvasStartFailed(error)
        else if (empty() && window.$canvasRecover?.(error)) return
        else if (!window.runProject) fail(error)
        else setTimeout(() => empty() && fail(error), 100)
    }
    window.addEventListener('error', (e) => failOutside(e.error ?? e.message))
    window.addEventListener('unhandledrejection', (e) => failOutside(e.reason))
    try {
        const refs = new Map()
        // The same key follows a row through filtering and reordering.
        window.$canvasItem = (id, key) => {
            if (typeof key !== 'string' && typeof key !== 'number') return id
            const prefix = typeof key === 'number' ? 'n' : 's'
            return id + '~' + prefix + encodeURIComponent(String(key).toWellFormed())
        }
        // Show the classes of the design in place of those that the code gives.
        window.$canvasClasses = (value, edits) => {
            const names = value.split(/\s+/).filter(Boolean)
            for (const [from, to] of edits) {
                const index = from ? names.indexOf(from) : names.length
                if (index >= 0) names.splice(index, from ? 1 : 0, ...(to ? [to] : []))
            }
            return names.join(' ')
        }
        // Every part of a visible text passes here. Remember what the canvas shows
        // for it and the original text, which leads to its place in the code.
        const texts = new Map()
        window.$canvasText = (id, key, value, draft) => {
            // The application out of sight has no draft.
            if (draft === null) return value
            if (typeof value !== 'string' && typeof value !== 'number') return value
            const original = String(value).trim()
            if (!original) return value
            const label = draft?.itemLabels?.[key === '$text' ? id : id + '~/' + key]
            const shown = label ?? draft?.texts?.[id.split('~', 1)[0]]?.[key]?.[original] ?? original
            if (!texts.has(id)) texts.set(id, new Map())
            const parts = texts.get(id)
            if (!parts.has(key)) parts.set(key, new Map())
            // Keep the latest text last.
            parts.get(key).delete(shown)
            parts.get(key).set(shown, original)
            return shown === original ? value : String(value).replace(original, () => shown)
        }
        function computedStyle(s) {
            const values = {}
            for (const name of measuredProperties) {
                values[name] = s.getPropertyValue(name)
            }
            const image = values['background-image']
            if (image?.includes('data:')) values['background-image'] = window.$canvasImageAddress?.(image) ?? image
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
            const specified = {}
            const longhands = new Map()
            const vertical = style.writingMode.startsWith('vertical')
            const inline = vertical ? ['top', 'bottom'] : ['left', 'right']
            const blockStart = style.writingMode === 'vertical-rl' ? 'right' : 'left'
            if (style.direction === 'rtl') {
                inline.reverse()
            }
            const logical = {
                'inline-size': vertical ? 'height' : 'width',
                'block-size': vertical ? 'width' : 'height',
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
                'width', 'height', 'inline-size', 'block-size', 'display', 'flex-direction', 'flex-wrap',
                'align-items', 'justify-content', 'grid-template-columns',
                'font-family', 'font-size', 'font-weight', 'color', 'background-color', 'letter-spacing', 'line-height',
                'box-shadow', 'filter', 'overflow-x', 'overflow-y', 'grid-template-rows', 'max-height', 'min-width', 'max-width', 'opacity',
            ])

            const inherited = new Set(['color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing'])
            const ancestors = []
            for (let node = parent; node; node = node.parentElement) {
                ancestors.push(node)
            }

            function record(selector, block, fromParent, layered = false, depth = 0) {
                const groups = new Map()
                for (const name of Array.from(block)) {
                    const gap = name === 'row-gap' || name === 'column-gap'
                    const spacing = gap || /^(?:margin-|padding-|border-.+-width$|min-height$)/.test(name)
                    if (fromParent && !(gap && depth === 1) && !inherited.has(name)) {
                        continue
                    }
                    if (!spacing && !controls.has(name) && !/^border-.+-(radius|color|style)$/.test(name)) {
                        continue
                    }
                    let property = name
                    if (name.startsWith('overflow-') && block.overflow) {
                        property = 'overflow'
                    } else if (name.startsWith('border-') && name.endsWith('-radius') && block.borderRadius) {
                        property = 'border-radius'
                    } else if (/^border-.+-(color|style)$/.test(name)) {
                        const shorthand = 'border-' + name.split('-').at(-1)
                        if (block.getPropertyValue(shorthand)) {
                            property = shorthand
                        }
                    } else if (spacing) {
                        property = gap && block.gap ? 'gap' : declaration(block, name)
                    }
                    if (!property || !block.getPropertyValue(property)) {
                        continue
                    }
                    if (!groups.has(property)) {
                        const priority = block.getPropertyPriority(property)
                        const value = block.getPropertyValue(property) + (priority ? ' !important' : '')
                        groups.set(property, entries.length)
                        const origin = block.getPropertyValue('--penbend-rule').trim()
                        entries.push({ selector, property, value, origin, depth, fromParent, priority, spacing, layered })
                    }
                    const index = groups.get(property)
                    const physical = name.replace(/(inline|block)-(start|end|size)/, edge => logical[edge])
                    const key = prefix + (fromParent ? 'parent-' + depth + '-' : '') + physical
                    if (!markers.has(key)) {
                        markers.set(key, { fromParent, depth, physical })
                    }
                    // Keep individual edges even when Inspect groups a shorthand.
                    if (!fromParent) {
                        const raw = block.getPropertyValue(name)
                        const shorthand = block.getPropertyValue(property)
                        const singleToken = /^var\(--[\w-]+\)$/.test(shorthand)
                        if (!longhands.has(index)) {
                            longhands.set(index, {})
                        }
                        longhands.get(index)[physical] = raw || (singleToken ? shorthand : '')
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
                        if (rule.style.length) {
                            for (const [index, node] of ancestors.entries()) {
                                if (node.matches(selector)) {
                                    record(selector, rule.style, true, layered, index + 1)
                                }
                            }
                        }
                    } else if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) {
                        continue
                    } else if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) {
                        continue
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
                for (const [index, node] of ancestors.entries()) {
                    record('', node.style, true, false, index + 1)
                }
                record('', el.style, false)
                const outer = ancestors.map(node => getComputedStyle(node))
                for (const [key, { fromParent, inline, depth, physical }] of markers) {
                    const source = fromParent ? outer[depth - 1] : style
                    const winnerIndex = parseInt(source.getPropertyValue(key), 10)
                    const winner = entries[winnerIndex]
                    const control = controlName(key)
                    if (winner?.priority && !winner.fromParent) {
                        const property = /^border-.+-radius$/.test(physical) ? 'border-radius' : physical
                        importantProperties.add(control ?? property)
                    }
                    const useInline = inline !== undefined && (!winner?.priority || entries[inline].priority)
                    if (!fromParent) {
                        const index = useInline ? inline : winnerIndex
                        const value = longhands.get(index)?.[physical]
                        if (value) {
                            specified[physical] = value
                        }
                    }
                    const used = useInline ? entries[inline] : winner
                    if (used) winners.add(used)
                    if (winner) {
                        // Normal unlayered rules beat Tailwind's utilities layer, also when an
                        // inline style of the design hides that. Explicit !important stays in control.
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
                    const target = entry.fromParent ? ancestors[entry.depth - 1] : el
                    entry.selector = entry.selector.split(',').filter(part => target.matches(part)).join(',').trim()
                }
            }
            const selectors = new Map(Array.from(el.classList, name => ['.' + CSS.escape(name), name]))
            const overriddenClasses = []
            // Two stylesheets can hold the same class. It works when one of them wins.
            const working = new Set(Array.from(winners, ({ selector, property }) => selector + ' ' + property))
            for (const entry of entries) {
                const name = selectors.get(entry.selector)
                if (name && !entry.fromParent && !working.has(entry.selector + ' ' + entry.property)) {
                    overriddenClasses.push({ name, property: entry.property })
                }
            }
            for (const property of protectedProperties) {
                stylesheetProperties.delete(property)
            }
            const winningRules = Array.from(winners)
            const rules = winningRules.filter(entry => !entry.fromParent || entry.spacing ||
                !winningRules.some(other => other.property === entry.property && other.depth < entry.depth &&
                    !/^(inherit|unset)( !important)?$/.test(other.value)))
            const overridden = entries.filter(entry => entry.origin && !entry.fromParent && !winners.has(entry))
            for (const entry of rules) {
                if (entry.selector && entry.origin) {
                    entry.count = Array.from(document.querySelectorAll(entry.selector))
                        .filter((element) => !element.closest('[data-canvas-hidden]')).length
                }
            }
            // Resolved pixels cannot distinguish auto from a fixed length.
            const computed = el.computedStyleMap?.()
            for (const axis of ['width', 'height']) {
                const value = computed?.get(axis)?.toString()
                if (!specified[axis] && ['auto', 'fit-content', 'max-content', 'min-content'].includes(value)) {
                    specified[axis] = value
                }
            }
            return {
                specified,
                rules,
                overridden,
                overriddenClasses,
                stylesheetProperties: Array.from(stylesheetProperties),
                importantProperties: Array.from(importantProperties),
            }
        }

        // The value that the code alone gives each style of a layer. The change is only for this
        // function: it puts the attributes back before the browser paints. The transitions of the
        // page must not start, also not on a layer that inherits a value.
        const still = document.createElement('style')
        still.textContent = '*,::before,::after{transition:none!important}'
        document.head.append(still)
        still.disabled = true
        function codeStyles(el, id, { classes, authored }, shown) {
            const before = { style: el.getAttribute('style'), class: el.getAttribute('class') }
            const own = scope && addressOf(id)
            const edits = scope ? styles?.[own.split('~', 1)[0]] : pageEdits[id.split('~', 1)[0]]
            const names = Object.keys(edits ?? {}).filter((name) => CSS.supports(name, 'inherit'))
            const code = document.createElement('i')
            code.style.cssText = (scope ? styled.get(el)?.original : authored) ?? ''
            // Another tag on the same element can have edits too. They stay.
            for (const mark of scope ? renderer.marksAt(el) : []) {
                if (mark.address === own || !renderer.takesStyle(mark)) continue
                const values = styles?.[mark.address.split('~', 1)[0]] ?? {}
                for (const [name, value] of Object.entries(values)) code.style.setProperty(name, value)
            }
            function restore() {
                for (const [name, value] of Object.entries(before)) {
                    if (value === null) el.removeAttribute(name)
                    else el.setAttribute(name, value)
                }
            }
            // A style and a class of the design can set the same property.
            const edited = new Set([...names, ...classes.map(({ property }) => property)])
            function withoutEdits(name) {
                if (names.includes(name)) {
                    const value = code.style.getPropertyValue(name)
                    if (value) el.style.setProperty(name, value, code.style.getPropertyPriority(name))
                    else el.style.removeProperty(name)
                }
                for (const { property, current, original } of classes) {
                    if (property !== name || (current && !el.classList.contains(current))) continue
                    if (current) el.classList.remove(current)
                    if (original) el.classList.add(original)
                }
            }
            const valueOf = (name, source) => ({
                value: getComputedStyle(el).getPropertyValue(name),
                ...(source ? { source } : {}),
            })
            still.disabled = false
            try {
                const values = Object.fromEntries(
                    measuredProperties.map((name) => [name, valueOf(name, shown[name])]),
                )
                edited.forEach(withoutEdits)
                const { specified } = inspectCascade(el, el.parentElement, getComputedStyle(el))
                const alone = new Map([...edited].map((name) => [name, valueOf(name).value]))
                restore()
                for (const name of edited) {
                    withoutEdits(name)
                    values[name] = valueOf(name, specified[name])
                    if (values[name].value !== alone.get(name)) values[name].depends = true
                    restore()
                }
                for (const { key, property } of classes) values[key] = values[property]
                return values
            } finally {
                restore()
                void getComputedStyle(el).opacity
                still.disabled = true
            }
        }

        function inspectBox(id, edits) {
            const vm = activeRefs().get(id)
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
            const { specified, rules, overridden, overriddenClasses, stylesheetProperties, importantProperties } = inspectCascade(el, parent, style)
            return {
                specified,
                code: edits && codeStyles(el, id, edits, specified),
                viewport: innerWidth,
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
                overridden: overridden.slice(0, 30),
            }
        }
        function spacingUnit(el) {
            const raw = getComputedStyle(el).getPropertyValue('--spacing').trim()
            if (/^[.\d]+px$/.test(raw)) return parseFloat(raw)
            if (/^[.\d]+rem$/.test(raw))
                return parseFloat(raw) * parseFloat(getComputedStyle(document.documentElement).fontSize)
        }
        const callbacks = new Map()
        // Vue joins neighboring texts in one node and React keeps them apart. An
        // element ends the line, and a text inside another layer belongs to that layer.
        function textLines(root, layers) {
            const lines = []
            let line
            function visit(node) {
                for (const child of node.childNodes) {
                    if (child.nodeType === Node.TEXT_NODE) {
                        if (!line) lines.push((line = { nodes: [], data: '' }))
                        line.nodes.push(child)
                        line.data += child.data
                        continue
                    }
                    line = undefined
                    if (child instanceof Element && !layers.has(child)) visit(child)
                    line = undefined
                }
            }
            visit(root)
            return lines.filter((line) => line.data.trim())
        }
        // Find each series of parts that makes the complete line.
        function matchLine(data, parts, at = 0, index = 0) {
            while (at < data.length && /\s/.test(data[at])) at++
            if (at === data.length) return [[]]
            return parts.slice(index).flatMap(([key, values], skipped) =>
                [...values].flatMap(([shown, original]) =>
                    data.startsWith(shown, at)
                        ? matchLine(data, parts, at + shown.length, index + skipped + 1).map(
                              (rest) => [{ key, original, start: at, end: at + shown.length }, ...rest],
                          )
                        : [],
                ),
            )
        }
        function textParts(id, el, layers) {
            const parts = [...(texts.get(id) ?? [])]
            if (!parts.length) return []
            const content = parts.filter(([key]) => !key.startsWith('$attr-'))
            const attributes = parts.filter(([key]) => key.startsWith('$attr-'))
            const lines = textLines(el, layers)
            const found = lines.flatMap((line) => {
                const props = line.nodes[0].parentElement.getAttribute('data-canvas-prop')?.split(' ') ?? []
                const supplied = attributes.flatMap((part) => matchLine(line.data, [part]))
                const own = supplied.filter(([part]) => props.includes(part.key.slice(6)))
                const matches = own.length ? own : [...matchLine(line.data, content), ...supplied]
                // The same text can occur more than once. Its order then leads to the part.
                const same = lines.filter((other) => other.data.trim() === line.data.trim())
                const ordered = !supplied.length && matches.length === same.length
                const match = matches.length === 1 ? matches[0] : ordered && matches[same.indexOf(line)]
                return (match || []).map((part) => ({ ...part, ...nodeAt(line, part) }))
            })
            // An attribute has no text node. The sidebar can still change it.
            for (const [key, values] of attributes) {
                if (found.some((part) => part.key === key)) continue
                const [shown, original] = [...values].at(-1)
                const input = key === '$attr-placeholder' && el.matches(':placeholder-shown:enabled')
                found.push({ key, original, shown, input: input ? el : undefined, hidden: !input })
            }
            return found
        }
        function nodeAt({ nodes }, { start, end }) {
            for (const node of nodes) {
                if (start < node.length) return { node, start, end }
                start -= node.length
                end -= node.length
            }
        }
        const projected = new Map()
        // The sandbox lays out a measured box for each canvas layer. The editor
        // draws the live, editable subtree at the resulting location.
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
            if (compare) return {}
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
        // The canvas gives a component without a background one that fits its text.
        function rootColors() {
            if (compare) return {}
            const preview = document.getElementById('preview')
            // Some components only have a text.
            const root = preview.children.length === 1 ? preview.children[0] : preview
            const { color, backgroundColor: background } = getComputedStyle(root)
            return { root: { color, background } }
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
            const strong = el.querySelector('strong')
            const label = direct?.data || (!strong && el.getAttribute('aria-label'))
            if (label) return label.trim().slice(0, 44)

            const walker = document.createTreeWalker(strong || el, NodeFilter.SHOW_TEXT)
            let text = ''
            while (text.length < 44 && walker.nextNode()) {
                const part = walker.currentNode.data.trim()
                if (part) text += (text ? ' ' : '') + part
            }
            return text.slice(0, 44)
        }
        function textBox(el, key) {
            const nodes = Array.from(el.childNodes).filter(
                (n) => n.nodeType === Node.TEXT_NODE && n.data.trim(),
            )
            if (nodes.length !== 1) return []
            return textBounds({ key, node: nodes[0] }, el)
        }
        function textBounds({ key, node, start = 0, end = node?.length, original, shown, hidden }, owner) {
            const el = node?.parentElement ?? owner
            if (getComputedStyle(el).visibility !== 'visible') return []
            const range = document.createRange()
            if (node) {
                range.setStart(node, start)
                range.setEnd(node, end)
            }
            const { x, y, width: w, height: h } = (node ? range : el).getBoundingClientRect()
            const s = getComputedStyle(el)
            const value = shown ?? node.data.slice(start, end).trim()
            return [
                {
                    x,
                    y,
                    w,
                    h,
                    key,
                    value,
                    original: original ?? value,
                    hidden: hidden || !w || !h,
                    size: parseFloat(s.fontSize),
                    weight: parseInt(s.fontWeight),
                },
            ]
        }
        // Replace just the text for the duration of a gesture. Its parent
        // still lays out the text, icons and other siblings using the project's CSS.
        function textPart(target) {
            if (target.scope === 'slot') return { node: projected.get(target.key)?.el }
            const el = nodeOf(activeRefs().get(target.id))
            if (!(el instanceof Element)) return
            const parts = target.key.startsWith('$')
                ? textParts(addressOf(target.id), el, layersOf(activeRefs())).filter(
                      (part) => part.key === target.key && !part.hidden,
                  )
                : [el, ...el.querySelectorAll('[data-canvas-prop]')]
                      .filter((n) => n.matches(`[data-canvas-prop~="${target.key}"]`))
                      .flatMap((label) => Array.from(label.childNodes))
                      .filter((n) => n.nodeType === Node.TEXT_NODE && n.data.trim() === target.value)
                      .map((node) => ({ node }))
            if (parts.length < 2) return parts[0]
            // One text can be visible in several places in a component.
            return parts.find((part) => {
                const [{ x, y }] = textBounds(part, el)
                return Math.abs(x - target.x) < 2 && Math.abs(y - target.y) < 2
            })
        }
        let endText
        function editInPlace(target, port) {
            endText?.()
            const part = textPart(target)
            const { node: original, input } = part ?? {}
            const [bounds] = part && (input || original?.isConnected) ? textBounds(part, input) : []
            if (bounds?.value !== target.value) {
                port.postMessage({ action: 'cancel' })
                port.close()
                return
            }
            const editor = input ?? document.createElement('span')
            const read = () => (input ? input.value : editor.textContent)
            let restore
            if (input) {
                input.value = target.value
                restore = () => (input.value = '')
            } else {
                const at = original.data.indexOf(target.value, part.start)
                const around = [original.data.slice(0, at), original.data.slice(at + target.value.length)]
                const [before, after] = around.map((text) => document.createTextNode(text))
                editor.contentEditable = 'plaintext-only'
                editor.setAttribute('role', 'textbox')
                editor.setAttribute('aria-label', 'Edit ' + target.label)
                editor.spellcheck = false
                editor.style.cssText =
                    'all:unset;display:inline;white-space:pre-wrap;outline:none;cursor:text;user-select:text;-webkit-user-select:text;pointer-events:auto;caret-color:currentColor;min-width:1px'
                if (getComputedStyle(original.parentElement).whiteSpace === 'nowrap')
                    editor.style.whiteSpace = 'pre'
                editor.textContent = target.value
                original.replaceWith(before, editor, after)
                restore = () => {
                    before.remove()
                    after.remove()
                    editor.replaceWith(original)
                }
            }
            const capture = new AbortController()
            const options = { capture: true, signal: capture.signal }
            const send = (action) => port.postMessage({ action, value: read() })
            endText = (action = 'cancel') => {
                if (action) send(action)
                endText = undefined
                capture.abort()
                restore()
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
                            read().length -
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
                (e) => {
                    e.stopImmediatePropagation()
                    send('input')
                    measure()
                },
                options,
            )
            editor.addEventListener('blur', () => done(true), options)
            editor.focus({ preventScroll: true })
            if (input) return input.select()
            const range = document.createRange()
            range.selectNodeContents(editor)
            const selection = window.getSelection()
            selection.removeAllRanges()
            selection.addRange(range)
        }
        const renderer = createRenderer({
            canvasRef, fail, failPart, committed, projected, projectedLayers,
            // The layers of a start that failed are not on the canvas.
            forget() {
                refs.clear()
                copies.clear()
                texts.clear()
            },
        })
        const { nodeOf } = renderer
        let queries = []
        let pending = false
        let ready = false
        let measureOnly = false
        let imitated = 0
        function committed() {
            const { names, reason } = window.$canvasMissing
            if (reason && !failures.size) {
                setTimeout(() => isBlank() && fail(explain(window.$canvasMissing)), 50)
            }
            if (names.size > imitated) {
                imitated = names.size
                report({ imitated: Array.from(names).slice(0, 30) })
            }
            if (measureOnly) {
                const roots = document.getElementById('preview').children
                const rect = roots.length === 1 && roots[0].getBoundingClientRect()
                report({ measured: true, w: rect?.right, h: rect?.bottom })
            } else {
                ready = true
                measure()
            }
        }
        // Mirror pseudo classes only in the selected sandbox. Keep width queries
        // intact even on touch devices where @media (hover: hover) is false.
        function mirrorStates(list) {
            for (let index = list.cssRules.length - 1; index >= 0; index--) {
                const rule = list.cssRules[index]
                if (rule instanceof CSSStyleRule) {
                    const selector = rule.selectorText.replace(/(?<!\\):(hover|disabled|focus)\b(?!-)/g, '[data-penbend-state="$1"]')
                    if (selector !== rule.selectorText) {
                        list.insertRule(selector + ' {' + rule.style.cssText + '}', index + 1)
                    }
                } else if (rule instanceof CSSMediaRule && /\(hover:\s*hover\)/.test(rule.conditionText)) {
                    const condition = rule.conditionText.replace(/\(hover:\s*hover\)/g, '(min-width: 0px)')
                    const copies = []
                    for (const child of rule.cssRules) {
                        if (child instanceof CSSStyleRule && child.selectorText.includes(':hover')) {
                            copies.push(child.selectorText.replace(/(?<!\\):hover\b/g, '[data-penbend-state="hover"]') + ' {' + child.style.cssText + '}')
                        }
                    }
                    if (copies.length) {
                        list.insertRule('@media ' + condition + '{' + copies.join('') + '}', index + 1)
                    }
                } else if (rule.cssRules && rule.insertRule) {
                    mirrorStates(rule)
                }
            }
        }
        let mirrored = false
        let forcedState
        let forcedElement
        function applyState() {
            const next = forcedState?.state && nodeOf(activeRefs().get(forcedState.id))
            if (next !== forcedElement) {
                forcedElement?.removeAttribute('data-penbend-state')
                forcedElement = next || undefined
            }
            if (next && next.getAttribute('data-penbend-state') !== forcedState.state) {
                next.setAttribute('data-penbend-state', forcedState.state)
            }
        }
        let scope
        let opened
        let styles
        const styled = new Map()
        const localRefs = new Map()
        const localAddresses = new Map()
        function activeRefs() {
            return scope ? localRefs : refs
        }
        // A shared component reports its texts with the address of its definition.
        function addressOf(id) {
            return scope ? localAddresses.get(id) : id
        }
        function layersOf(entries) {
            return new Set(Array.from(entries.values(), (vm) => nodeOf(vm)))
        }

        // Follow the opened components from the page to the last one.
        function openedComponent() {
            const [site, ...addresses] = scope.path
            let vm = refs.get(site)
            for (const address of addresses) {
                if (!vm) return
                vm = Array.from(renderer.marksIn(vm)).find((mark) => mark.address === address)?.vm
            }
            if (nodeOf(vm)?.isConnected) return vm
        }
        function collectScope() {
            localRefs.clear()
            localAddresses.clear()
            opened = scope && openedComponent()
            for (const { vm, address } of opened ? renderer.marksIn(opened) : []) {
                const [key, repeat] = address.split(/~(.*)/s)
                if (!Object.hasOwn(scope.markers, key)) continue
                const id = scope.markers[key] + (repeat ? '~' + repeat : '')
                // A layer can show more than once. The first one is its place.
                if (localRefs.has(id)) continue
                localRefs.set(id, vm)
                localAddresses.set(id, address)
            }
        }
        // An edit in a component shows in every use on the page. A style on the tag of a
        // component comes after the styles of its root, as in the finished code.
        function draftStyles() {
            const current = new Map()
            if (!styles) return current
            for (const element of document.body.querySelectorAll('*')) {
                for (const mark of renderer.marksAt(element)) {
                    const values = styles[mark.address.split('~', 1)[0]]
                    if (values && renderer.takesStyle(mark)) {
                        current.set(element, { ...current.get(element), ...values })
                    }
                }
            }
            return current
        }

        function applyStyles(current) {
            for (const [element, previous] of styled) {
                if (JSON.stringify(current.get(element)) === JSON.stringify(previous.values)) continue
                if (previous.original === null) element.removeAttribute('style')
                else element.setAttribute('style', previous.original)
                styled.delete(element)
            }
            for (const [element, values] of current) {
                if (styled.has(element)) continue
                styled.set(element, { values, original: element.getAttribute('style') })
                for (const [key, value] of Object.entries(values)) {
                    element.style.setProperty(key, value)
                }
            }
        }

        const projectFaces = new Set()
        const requestedFonts = new Set()
        // Each text on the page needs its font, also inside a component that is not open.
        function usedFonts() {
            const used = new Map()
            const add = (el, text) => {
                const { fontFamily, fontWeight: weight, fontStyle } = getComputedStyle(el)
                const family = fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
                if (projectFaces.has(family) || !requestedFonts.has(family)) return
                const italic = fontStyle !== 'normal'
                const key = [family, weight, italic].join()
                if (!used.has(key)) used.set(key, { family, weight, italic, characters: new Set() })
                for (const character of text) used.get(key).characters.add(character)
            }
            // The application out of sight has the same texts again.
            const walker = document.createTreeWalker(
                document.body,
                NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
                (node) => node.nodeType === 1 && node.matches('script,style,[data-canvas-hidden]')
                    ? NodeFilter.FILTER_REJECT
                    : NodeFilter.FILTER_ACCEPT,
            )
            while (walker.nextNode()) {
                const node = walker.currentNode
                if (node.nodeType === 3) {
                    if (node.data.trim()) add(node.parentElement, node.data)
                } else if (node.matches('input,textarea,select')) {
                    add(node, (node.value ?? '') + (node.placeholder ?? ''))
                }
            }
            return Array.from(used.values(), ({ characters, ...font }) => ({
                ...font,
                text: Array.from(characters).slice(0, 2048).join(''),
            }))
        }
        // A drag measures the page many times each second, but it does not change the fonts.
        let reportedFonts
        let fontTimer
        function reportFonts() {
            if (!requestedFonts.size || fontTimer) return
            fontTimer = setTimeout(() => {
                fontTimer = undefined
                const fonts = usedFonts()
                const key = JSON.stringify(fonts)
                if (key === reportedFonts) return
                reportedFonts = key
                report({ fonts })
            }, reportedFonts ? 100 : 0)
        }
        // Keep the last result while the user types, so the layer tree does not change.
        const measuredTexts = new Map()
        // Raw HTML, form values and some components show text without a known part.
        function hasText(el, layers) {
            if (el.matches('input:not([type=checkbox],[type=radio]),textarea') && el.value) return true
            return textLines(el, layers).some((line) => line.data.trim())
        }
        function measureTexts(id, el, layers, local) {
            if (!endText) {
                const parts = textParts(local ? localAddresses.get(id) : id, el, layers)
                measuredTexts.set(id, parts.flatMap((part) => textBounds(part, el)))
            }
            return measuredTexts.get(id) ?? []
        }
        // An element with display: contents has no box, but its children can show.
        function isRendered(el) {
            const parent = getComputedStyle(el).display === 'contents' && el.parentElement
            return parent ? isRendered(parent) : el.getClientRects().length > 0
        }
        function boxOf(vm) {
            const el = nodeOf(vm)
            const { x, y, width: w, height: h } = renderer.boundsFor?.(vm, el) ?? el.getBoundingClientRect()
            return { x, y, w, h }
        }
        function measuredSites(entries) {
            const sites = []
            const layers = layersOf(entries)
            // A keyed reorder can move DOM nodes without reattaching refs.
            const rows = []
            for (const [id, vm] of entries) {
                const el = nodeOf(vm)
                if (!el?.getBoundingClientRect || !el.isConnected) continue
                const { x, y, w, h } = boxOf(vm)
                // The layer list shows the page at its current width.
                if (!w && !h && !isRendered(el)) continue
                if (id.includes('~')) rows.push({ el, index: sites.length })
                const box = { id, x, y, w, h }
                const address = entries === localRefs ? localAddresses.get(id) : id
                const fields = renderer.fieldsFor(vm, address)
                const parts = measureTexts(id, el, layers, entries === localRefs)
                const site = { ...box, texts: parts }
                if (!fields || renderer.takesStyle({ vm, address })) {
                    const style = getComputedStyle(el)
                    Object.assign(site, {
                        classes: el.getAttribute('class')?.slice(0, 4000),
                        tag: el.localName,
                        style: computedStyle(style),
                        ...(el.localName === 'img'
                            ? { picture: { url: el.currentSrc, w: el.naturalWidth, h: el.naturalHeight } }
                            : {}),
                        floating: (style.position === 'absolute' || style.position === 'fixed') &&
                            !(Number(style.zIndex) < 0),
                        spacing: spacingUnit(el),
                        rootSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
                        label: el.childElementCount ? '' : (el.getAttribute('placeholder') || el.textContent.trim()).slice(0, 44),
                        fixedText: !parts.length && hasText(el, layers),
                    })
                }
                if (fields) {
                    const labels = [el, ...el.querySelectorAll('[data-canvas-prop]')].flatMap((label) =>
                        (label.getAttribute('data-canvas-prop')?.split(' ') ?? []).flatMap((key) => {
                            const field = fields.find((f) => f.key === key && !f.untyped)
                            if (typeof field?.initial !== 'string') return []
                            if (renderer.hasLabel?.(vm, label) === false) return []
                            return textBox(label, key).filter(
                                (hit) => hit.value === field.initial.trim(),
                            )
                        }),
                    )
                    Object.assign(site, {
                        fields,
                        texts: [...labels, ...parts],
                        label: componentLabel(el) || site.label,
                    })
                }
                sites.push(site)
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
            return sites
        }

        function measure() {
            if (!ready || pending) return
            pending = true
            requestAnimationFrame(() => {
                pending = false
                if (!ready) return
                collectCopies()
                renderer.beforeMeasure?.(refs)
                refs.forEach(watch)
                applyStyles(draftStyles())
                collectScope()
                applyState()
                reportFonts()
                if (compare) {
                    report({
                        compared: true,
                        ...componentSize(),
                        height: document.documentElement.scrollHeight,
                        overflow: document.documentElement.scrollWidth > innerWidth,
                    })
                } else
                    report({
                        sites: measuredSites(refs),
                        scope: scope?.token,
                        definition: opened && measuredSites(localRefs),
                        opened: opened && boxOf(opened),
                        slotHits: slotBoxes(),
                        slotBoxes: layerBoxes(),
                        ...componentSize(),
                        ...inlineSize(),
                        ...rootColors(),
                        media: Object.fromEntries(
                            queries.map((query) => [query, matchMedia(query).matches]),
                        ),
                        overflow: document.documentElement.scrollWidth > innerWidth,
                    })
            })
        }
        const observer = new ResizeObserver(measure)
        const watched = new WeakSet()
        // A component can show its first element later.
        function watch(vm) {
            const el = nodeOf(vm)
            if (!el || watched.has(el)) return
            watched.add(el)
            observer.observe(el)
        }
        // A component can show the contents that it gives values to more than once. The first one
        // on the page is the layer.
        const copies = new Map()
        const owners = new WeakMap()
        function collectCopies() {
            for (const [id, all] of copies) {
                refs.delete(id)
                for (const vm of all) {
                    const el = nodeOf(vm)
                    if (owners.get(vm) !== id || (el && !el.isConnected)) {
                        all.delete(vm)
                        continue
                    }
                    const first = nodeOf(refs.get(id))
                    const isEarlier =
                        first?.compareDocumentPosition(el ?? first) & Node.DOCUMENT_POSITION_PRECEDING
                    if (!first || isEarlier) refs.set(id, vm)
                }
            }
        }
        function canvasRef(id) {
            if (!callbacks.has(id))
                callbacks.set(id, (vm) => {
                    if (id.startsWith('given')) {
                        if (!copies.has(id)) copies.set(id, new Set())
                        if (vm) copies.get(id).add(vm)
                        if (vm) owners.set(vm, id)
                    } else if (vm) refs.set(id, vm)
                    else refs.delete(id)
                    measure()
                })
            return callbacks.get(id)
        }
        window.addEventListener('resize', measure)
        // A style that changes in steps has its final value only at the end.
        for (const name of ['transitionend', 'transitioncancel', 'animationend']) {
            document.addEventListener(name, (e) => {
                if (!e.propertyName?.startsWith('--penbend')) measure()
            })
        }
        let compare = false
        let pageEdits = {}
        let overrides = []
        window.addEventListener('message', (e) => {
            if (e.source !== parent) return
            if (e.data?.action === 'font') {
                const face = new FontFace(e.data.name, e.data.data, e.data.descriptors)
                document.fonts.add(face)
                face.loaded.then(measure, () => document.fonts.delete(face))
                return
            }
            if (e.data?.action === 'scope') {
                scope = e.data.scope
                styles = Object.keys(e.data.styles ?? {}).length ? e.data.styles : undefined
                measure()
                return
            }
            if (e.data?.action === 'preview-state') {
                if (!mirrored && e.data.state) {
                    mirrored = true
                    for (const sheet of document.styleSheets) {
                        try {
                            mirrorStates(sheet)
                        } catch {
                            // External stylesheets may be inaccessible.
                        }
                    }
                }
                forcedState = e.data
                applyState()
                measure()
                return
            }
            if (e.data?.action === 'inspect-box' && e.ports[0]) {
                e.ports[0].postMessage(inspectBox(e.data.id, e.data.edits))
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
            for (const name of e.data.fonts || []) requestedFonts.add(name)
            queries = e.data.media || []
            // Projected icons using currentColor inherit from their actual place in the slot.
            document.getElementById('preview').style.color = e.data.slotColor ?? ''
            sizing.textContent =
                '#preview > :only-child {' +
                (e.data.fillWidth ? 'width:100%;' : '') +
                (e.data.fillHeight ? 'height:100vh;' : '') +
                '}'
            measureComponent = e.data.measureComponent
            if (measureComponent) observer.observe(document.getElementById('preview'))
            const root = document.documentElement.style
            for (const name of overrides) root.removeProperty(name)
            overrides = Object.keys(e.data.colors || {}).filter((key) => key.startsWith('--'))
            for (const name of overrides) root.setProperty(name, e.data.colors[name])
            ready = false
            pageEdits = e.data.nested ?? {}
            measureOnly = e.data.measureOnly
            if (failures.size) {
                failures.clear()
                cause = undefined
                report({ failures: [] })
            }
            renderer.update(e.data)
        })
        for (const face of document.fonts) projectFaces.add(face.family.replace(/^['"]|['"]$/g, ''))
        report({ fields: renderer.fields })
    } catch (error) {
        fail(error)
    }
};
