import type { ObjectDirective } from 'vue';

// Customizable native pickers dispatch pointer events on options. A cancelled
// picker doesn't dispatch change, so also monitor its open state during preview.
type Show = (value?: string) => void
const cleanups = new WeakMap<HTMLSelectElement, () => void>();
export const vOptionPreview: ObjectDirective<HTMLSelectElement, Show> = {
    mounted(el, binding) {
        if (! CSS.supports('selector(select:open)')) return;
        let frame = 0;
        let previous: string | undefined;
        function clear() {
            cancelAnimationFrame(frame);
            if (previous !== undefined) binding.value();
            previous = undefined;
        }
        function check() {
            if (! el.matches(':open')) clear();
            else frame = requestAnimationFrame(check);
        }
        function hover(event: Event) {
            const option = event.target;
            if (! (option instanceof HTMLOptionElement) || option.disabled || ! el.matches(':open')) return;
            if (previous === option.value) return;
            cancelAnimationFrame(frame);
            previous = option.value;
            binding.value(previous);
            check();
        }
        el.addEventListener('pointerover', hover);
        el.addEventListener('change', clear);
        el.addEventListener('blur', clear);
        cleanups.set(el, () => {
            clear();
            el.removeEventListener('pointerover', hover);
            el.removeEventListener('change', clear);
            el.removeEventListener('blur', clear);
        });
    },
    beforeUnmount(el) {
        cleanups.get(el)?.();
        cleanups.delete(el);
    },
};
