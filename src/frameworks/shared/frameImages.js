// The frame cannot load an image of another website. Ask the editor for it, which only gives the
// images that the project names. An image without an answer becomes a neutral picture.
(function previewImages() {
    if (window === window.parent || window.origin !== 'null') {
        return;
    }

    function drawing(content, size) {
        return (
            'data:image/svg+xml,' +
            encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${content}</svg>`,
            )
        );
    }

    const empty = drawing('', 1);
    const missing = drawing(
        `<rect width="100%" height="100%" fill="#94a3b8" fill-opacity=".18"/>
        <svg viewBox="-12 -12 48 48" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>`,
        48,
    );
    const known = new Map();
    // What to change when an image arrives.
    const waiting = new Map();
    // The style report of the canvas shows the address of the project, not the data.
    const addresses = new Map();
    let question = [];

    function ask() {
        // The editor answers up to a hundred images at once.
        window.parent.postMessage({ webImages: question.splice(0, 100) }, '*');

        if (question.length) {
            setTimeout(ask);
        }
    }

    function isOutside(address) {
        return !!address && !/^(?:data|blob|about):|^#/i.test(address.trim());
    }

    // Use an image now, or when it arrives.
    function read(address, use) {
        const text = address.trim();
        const full = text.startsWith('//') ? 'https:' + text : text;

        if (!/^https:/i.test(full)) {
            return use(missing);
        }

        if (known.has(full)) {
            return use(known.get(full) ?? missing);
        }

        if (waiting.has(full)) {
            return waiting.get(full).push(use);
        }

        waiting.set(full, [use]);

        if (question.push(full) === 1) {
            setTimeout(ask);
        }
    }

    window.addEventListener('message', ({ source, data }) => {
        if (source !== window.parent || data?.action !== 'webImages') {
            return;
        }

        for (const [address, image] of Object.entries(data.images)) {
            known.set(address, image);

            if (image) {
                addresses.set(image, address);
            }

            const uses = waiting.get(address) ?? [];
            waiting.delete(address);
            uses.forEach((use) => use(image ?? missing));
        }
    });

    window.$canvasImageAddress = (value) =>
        value.replace(/url\("(data:image[^"]*)"\)/g, (text, data) =>
            addresses.has(data) ? `url("${addresses.get(data)}")` : text,
        );

    // Each element has one attribute with one address.
    function showElement(element) {
        const attribute = element.localName === 'image' ? 'href' : 'src';
        // A browser prefers these files over the address in the source.
        const [first] = element.getAttribute('srcset')?.trim().split(/,?\s+/) ?? [];

        if (isOutside(first)) {
            element.removeAttribute('srcset');

            if (element.localName === 'img' && !element.getAttribute('src')) {
                element.setAttribute('src', first);
            }
        }

        const address = element.getAttribute(attribute);

        if (element.localName === 'source' || !isOutside(address)) {
            return;
        }

        element.setAttribute(attribute, empty);
        read(address, (image) => {
            // The application can choose another image before this one arrives.
            if (element.getAttribute(attribute) === empty) {
                element.setAttribute(attribute, image);
            }
        });
    }

    const outside = /url\(\s*(["']?)((?:https:)?\/\/[^"')]+)\1\s*\)/gi;

    function showStyle(style) {
        for (const name of style) {
            const value = style.getPropertyValue(name);

            for (const [text, , address] of value.matchAll(outside)) {
                read(address, (image) => {
                    const current = style.getPropertyValue(name);

                    if (image !== missing && current.includes(text)) {
                        const next = current.replace(text, () => `url("${image}")`);
                        style.setProperty(name, next, style.getPropertyPriority(name));
                    }
                });
            }
        }
    }

    function showRules(rules) {
        for (const rule of rules) {
            if (rule.style) {
                showStyle(rule.style);
            }

            if (rule.cssRules) {
                showRules(rule.cssRules);
            }
        }
    }

    function show(element) {
        if (element.localName === 'style') {
            // Most stylesheets have no such address, and some have many thousands of rules.
            if (element.textContent.search(outside) >= 0 && element.sheet) {
                showRules(element.sheet.cssRules);
            }
        } else if (element.matches('img, source, image')) {
            showElement(element);
        }

        if (element.getAttribute('style')?.search(outside) >= 0) {
            showStyle(element.style);
        }
    }

    function showAll(root) {
        if (root.matches?.('*')) {
            show(root);
        }

        root.querySelectorAll('img, source, image, style, [style*="url("]').forEach(show);
    }

    // An image that is not in the page yet can also report that it did not load.
    const { set, ...source } = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...source,
        set(value) {
            set.call(this, value);
            showElement(this);
        },
    });
    new MutationObserver((records) => {
        for (const { type, target, addedNodes } of records) {
            if (type === 'attributes') {
                show(target);
            }

            for (const node of addedNodes) {
                if (node.nodeType === Node.ELEMENT_NODE) {
                    showAll(node);
                } else if (target.localName === 'style') {
                    show(target);
                }
            }
        }
    }).observe(document, {
        attributeFilter: ['src', 'srcset', 'href', 'style'],
        childList: true,
        subtree: true,
    });
    showAll(document);
})();
