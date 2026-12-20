// A sandboxed frame has an opaque origin. Supply fresh, frame-local preferences
// before the first project module runs, without granting access to browser data.
(function previewPreferences() {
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

    Object.defineProperty(window, 'localStorage', { value: storage() });
    Object.defineProperty(window, 'sessionStorage', { value: storage() });
    Object.defineProperty(document, 'cookie', { get: () => '', set: () => {} });
})();
