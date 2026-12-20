// Compiled into the sandbox with the connected project's own React runtime.
window.mountReact = function(Component, createElement, createRoot, fields) {
    const send = (payload) => parent.postMessage({ preview: true, ...payload }, '*')
    const container = document.getElementById('preview')
    const root = createRoot(container)
    const sizing = document.createElement('style')
    document.head.append(sizing)
    let colors = []
    let options
    let frame
    let previous
    let feedback = 0
    function measure() {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
            if (!options) return
            const box = container.children.length === 1 && container.firstElementChild.getBoundingClientRect()
            if (options.measureOnly) return send({ measured: true, w: box?.right, h: box?.bottom })
            const height = Math.ceil(box ? box.bottom : container.getBoundingClientRect().bottom)
            feedback = previous === innerHeight && height !== innerHeight ? feedback + 1 : 0
            if (feedback > 2) return
            previous = height
            send({ sites: [], componentHeight: height, overflow: document.documentElement.scrollWidth > innerWidth })
        })
    }
    new ResizeObserver(measure).observe(container)
    window.addEventListener('resize', measure)
    window.addEventListener('message', (event) => {
        if (event.source !== parent || event.data?.action !== 'props') return
        options = event.data
        const style = document.documentElement.style
        for (const key of colors) style.removeProperty(key)
        colors = Object.keys(options.colors || {}).filter((key) => key.startsWith('--'))
        for (const key of colors) style.setProperty(key, options.colors[key])
        sizing.textContent = '#preview > :only-child {' +
            (options.fillWidth ? 'width:100%;' : '') +
            (options.fillHeight ? 'height:100vh;' : '') + '}'
        root.render(createElement(Component, options.values))
    })
    send({ fields })
}
