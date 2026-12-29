// Runs in each preview before the project. A component can need something that only its complete
// application has. After it fails, it starts again and then the project's own code does nothing
// with a value that is missing. The build puts these functions in that code, see guards.ts. Code
// that works gives the same result before and after that.
{
    const names = new Set()
    let isAllowed = false

    // The methods that a text, a list or a date has. Without that value, they have no result.
    const kinds = [Array, String, Number, Date, Map, Set, Promise, URLSearchParams]
    const isCommon = (name) => kinds.some(({ prototype }) => name in prototype)
    const isBrowser = (call) => /\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(call))

    // The last part of a name such as cart.empty_title says what the text is.
    function readable(name) {
        if (!/^[a-z][\w-]*([.:/][\w-]+)+$/i.test(name)) return name
        const words = name.match(/[\w-]+$/)[0].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
        return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase()
    }

    // A function that gets a text, such as a translation, gives a text back.
    function skip(name, [first]) {
        if (typeof name !== 'string' || isCommon(name)) return undefined
        if (name) names.add(name)
        return typeof first === 'string' ? readable(first) : undefined
    }

    function attempt(call, self, name, values) {
        const drop = () => {
            if (!isBrowser(call)) skip(name, [])
        }
        try {
            const value = Reflect.apply(call, self, values)
            // An error can also come later.
            return value instanceof Promise ? value.catch(drop) : value
        } catch (error) {
            // React waits for a promise.
            if (typeof error?.then === 'function') throw error
            drop()
        }
    }

    const careful =
        (call, self, name) =>
        (...values) =>
            typeof call === 'function' ? attempt(call, self, name, values) : skip(name, values)

    // (user ?? $canvasOr('user')).name
    window.$canvasOr = (name, other = Object.create(null)) => {
        if (!isAllowed) return undefined
        if (name) names.add(name)
        return other
    }
    // $canvasOf(user).load(1)
    window.$canvasOf = (object) =>
        isAllowed ? new Proxy({}, { get: (_, name) => careful(object?.[name], object, name) }) : object
    // $canvasDo(load, 'load')(1)
    window.$canvasDo = (call, name) => {
        if (isAllowed) return careful(call, undefined, name)
        if (typeof call !== 'function') throw new TypeError((name || 'This') + ' is not a function')
        return call
    }
    // `By ${$canvasPart(user)}`
    window.$canvasPart = (value) =>
        isAllowed && (value === undefined || Number.isNaN(value)) ? '' : value
    // $canvasTry(() => user?.load(1)) and $canvasTry(() => new User(1))
    window.$canvasTry = (action) => (isAllowed ? attempt(action, undefined, '', []) : action())

    // $canvasThrow(new Error('No user')). React waits for a promise.
    window.$canvasThrow = (error) => {
        if (!isAllowed || typeof error?.then === 'function') throw error
    }
    // Only React needs this one, see its boot file.
    window.$canvasType = (type) => type

    // The code of a package has no such functions. It gets a value that does nothing, also for each
    // property and each call of it.
    const known = new Map()
    const nothing = () =>
        new Proxy(function () {}, {
            get(_, key) {
                if ([Symbol.toPrimitive, 'toString', 'toJSON'].includes(key)) return () => ''
                if (key === Symbol.iterator) return () => [].values()
                // These tell Vue, React and a promise what kind of value they have.
                const isKind = /^(then|constructor|prototype|\$\$typeof|__v_.*)$/
                return typeof key !== 'string' || isKind.test(key) ? undefined : nothing()
            },
            set: () => true,
            apply: (_, self, values) => (typeof values[0] === 'string' ? readable(values[0]) : nothing()),
            construct: () => nothing(),
        })

    window.$canvasMissing = {
        names,
        isAllowed: () => isAllowed,
        // The first error is the reason, if nothing shows.
        allow(error) {
            this.reason ??= error
            isAllowed = true
        },
        // The application out of sight can miss a value that the component does not need.
        async lend(action) {
            const [before, known] = [isAllowed, new Set(names)]
            isAllowed = true
            try {
                return await action()
            } finally {
                isAllowed = before
                for (const name of names) if (!known.has(name)) names.delete(name)
            }
        },
        standIn(name) {
            names.add(name)
            if (!known.has(name)) known.set(name, nothing())
            return known.get(name)
        },
        // A name that nobody declared belongs to a script of the page, for example of a server.
        declare(error) {
            const text = error instanceof ReferenceError ? error.message : ''
            const [, name] = /^(?:Can't find variable: )?([\w$]+)(?: is not defined)?$/.exec(text) ?? []
            if (!name || name in window) return false
            names.add(name)
            window[name] = undefined
            return true
        },
    }
}
