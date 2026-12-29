// Runs the start file of the project next to the preview. The application gets the page that it
// expects, out of sight. The renderers then take over its plugins and providers. The result is the
// element for the component.
window.runProject = async function runProject(start, mounted) {
    const { load, page, isPage, opens, isOpened } = start
    window.$canvasStart = start
    let { problem } = start
    const { documentElement, body } = new DOMParser().parseFromString(page, 'text/html')
    for (const [to, from] of [
        [document.documentElement, documentElement],
        [document.body, body],
    ]) {
        for (const { name, value } of from.attributes) {
            if (!to.hasAttribute(name)) to.setAttribute(name, value)
        }
    }
    function hide(element) {
        element.style.setProperty('display', 'none', 'important')
        element.setAttribute('data-canvas-hidden', '')
    }
    const scripts = Array.from(documentElement.querySelectorAll('script'))
    const isScript = ({ type }) => !type || /^(text|application)\/(java|ecma)script$/i.test(type)
    const elements = Array.from(body.children).filter((element) => element.tagName !== 'SCRIPT')
    // A dialog can need an empty element of the page. The others show a loading screen or the app.
    elements.filter((element) => element.hasChildNodes()).forEach(hide)
    document.body.append(...elements)
    // A server can put data in a script that is not code. The application looks for it.
    const data = scripts.filter((script) => !isScript(script) && script.type !== 'module')
    document.head.append(...data.filter(({ ownerDocument }) => ownerDocument !== document))

    // A server can put the name and the data of its page in the document, in an element or in a
    // script. Only an application that opens this page reads it.
    function readPage() {
        const url = '/' + opens.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase().replace(/(^|\/)index$/, '')
        const data = window.$canvasPageData(url, isOpened)
        start.isRead = true
        return JSON.stringify({ component: opens, props: { errors: {}, ...(data?.props ?? data) }, url, version: null })
    }
    const isData = { configurable: true, enumerable: true, get: readPage }
    for (const element of opens ? elements.filter(({ id }) => id) : []) {
        const script = document.createElement('script')
        script.type = 'application/json'
        script.dataset.page = element.id
        Object.defineProperty(script, 'textContent', isData)
        const dataset = Object.defineProperty({ ...element.dataset }, 'page', isData)
        Object.defineProperty(element, 'dataset', { value: dataset })
        document.head.append(script)
    }

    // A page also has scripts of other services. Their mistakes do not stop the application.
    window.$canvasStartFailed = () => {}
    for (const { textContent } of scripts.filter((script) => isScript(script) && !script.src)) {
        const script = document.createElement('script')
        script.textContent = textContent
        document.head.append(script)
    }

    const delay = (time) => new Promise((resolve) => setTimeout(resolve, time))
    const failed = new Promise((resolve) => {
        // An application can continue after a failed request, so give it some more time. The error
        // that stops the start file is the reason to show. Without one, the last error is.
        let stopped = false
        window.$canvasStartFailed = (error, stops = false) => {
            if (stopped) return
            stopped = stops
            const missing = window.$canvasUnanswered(error)
            problem = missing ? 'Add sample data for ' + missing + '.' : String(error?.message ?? error)
            setTimeout(resolve, 300)
        }
        if (problem) return resolve()
        load().catch((error) => window.$canvasStartFailed?.(error, true))
        setTimeout(resolve, 3000)
    })
    const target = await Promise.race([mounted, failed])
    const preview = document.getElementById('preview')

    if (!target) {
        delete window.$canvasStartFailed
        problem ??= 'It did not mount an application.'
        parent.postMessage({ preview: true, problem: problem.slice(0, 250) }, '*')
        return preview
    }

    // The rules for the element of the application also change its pages.
    const place = isPage ? target.cloneNode(false) : preview
    if (isPage) {
        place.style.removeProperty('display')
        place.removeAttribute('data-canvas-hidden')
    }

    // Its first page can arrive later. Wait until the application stops changing.
    hide(target)
    let changed = true
    const observer = new MutationObserver(() => {
        changed = true
    })
    observer.observe(target, { attributes: true, childList: true, characterData: true, subtree: true })
    for (let i = 0; changed && i < 20; i++) {
        changed = false
        await delay(25)
    }
    observer.disconnect()
    // The document with these pages replaces this one.
    if (window.$canvasPages.length) return new Promise(() => {})
    // Hide what the application itself put outside its element, such as messages.
    const own = [preview, ...elements]
    Array.from(document.body.children)
        .filter((element) => !own.includes(element) && element.hasChildNodes())
        .filter((element) => !['SCRIPT', 'STYLE'].includes(element.tagName))
        .forEach(hide)
    delete window.$canvasStartFailed
    if (isPage) preview.append(place)
    return place
};
