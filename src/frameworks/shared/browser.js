// A sandboxed frame has an opaque origin and no network. Before the first project module runs,
// supply what a browser gives an application: empty storage, a history and answers from a server.
(function previewBrowser() {
    if (window === window.parent || window.origin !== 'null') {
        return;
    }

    function storage() {
        const values = new Map();

        return {
            get length() {
                return values.size;
            },
            key(index) {
                return Array.from(values.keys())[index] ?? null;
            },
            getItem(key) {
                return values.get(String(key)) ?? null;
            },
            setItem(key, value) {
                values.set(String(key), String(value));
            },
            removeItem(key) {
                values.delete(String(key));
            },
            clear() {
                values.clear();
            },
        };
    }

    // A link or a script must not take the frame to another page.
    window.navigation?.addEventListener('navigate', (event) => {
        if (event.cancelable && !event.destination.sameDocument) {
            event.preventDefault();
        }
    });

    Object.defineProperty(window, 'localStorage', { value: storage() });
    Object.defineProperty(window, 'sessionStorage', { value: storage() });
    Object.defineProperty(document, 'cookie', { get: () => '', set: () => {} });

    // The frame must keep its address, and must not add steps to the history of the editor.
    const { replaceState } = History.prototype;
    History.prototype.replaceState = History.prototype.pushState = function (state) {
        replaceState.call(this, state, '');
    };

    // Ask the editor for a page that this build does not have. It sends a new document.
    const pages = (window.$canvasPages = []);
    window.$canvasOpenPage = (path) => {
        if (pages.push(path) === 1) {
            setTimeout(() => window.parent.postMessage({ preview: true, pages }, '*'));
        }
    };

    const answers = window.$canvasAnswers ?? {};
    const requests = new Map();

    // Name a request like the project's sample data does, and find its answer.
    function answer(method, address) {
        const url = new URL(address, document.baseURI);
        const { origin } = new URL(document.baseURI);
        const name = method.toUpperCase() + ' ' + (url.origin === origin ? '' : url.origin) + url.pathname;
        const known = [name + url.search, name].find((key) => Object.hasOwn(answers, key));
        requests.set(known ?? name, known !== undefined);
        window.parent.postMessage(
            {
                preview: true,
                requests: Array.from(requests, ([name, answered]) => ({ name, answered })),
            },
            '*',
        );

        if (known === undefined) {
            throw new TypeError('Failed to fetch ' + name);
        }

        return JSON.stringify(answers[known]);
    }

    // A page without its data is not a broken page. Libraries keep these words in their own errors.
    window.$canvasUnanswered = (error) => {
        const message = String(error?.message ?? error);
        const missing = Array.from(requests.keys()).filter((name) => !requests.get(name));

        return /network error|failed to fetch/i.test(message)
            ? (missing.find((name) => message.includes(name)) ?? missing.at(-1))
            : undefined;
    };

    window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : undefined;
        const body = answer(init?.method ?? request?.method ?? 'GET', request?.url ?? input);

        return new Response(body, { headers: { 'Content-Type': 'application/json' } });
    };

    window.XMLHttpRequest = class extends EventTarget {
        readyState = 0;
        status = 0;
        statusText = '';
        response = '';
        responseText = '';
        responseType = '';
        upload = new EventTarget();
        open(method, url) {
            Object.assign(this, { method, responseURL: String(url), readyState: 1 });
        }
        setRequestHeader() {}
        overrideMimeType() {}
        abort() {}
        getResponseHeader(name) {
            return /^content-type$/i.test(name) ? 'application/json' : null;
        }
        getAllResponseHeaders() {
            return 'content-type: application/json\r\n';
        }
        send() {
            let result = 'load';

            try {
                this.responseText = answer(this.method, this.responseURL);
                this.response =
                    this.responseType === 'json' ? JSON.parse(this.responseText) : this.responseText;
                this.status = 200;
            } catch {
                result = 'error';
            }

            this.readyState = 4;
            setTimeout(() => {
                for (const name of ['readystatechange', result, 'loadend']) {
                    const event = new ProgressEvent(name);
                    this['on' + name]?.(event);
                    this.dispatchEvent(event);
                }
            });
        }
    };
})();
