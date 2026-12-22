import { type ObjectDirective, ref } from 'vue';

// Customizable native pickers dispatch pointer events on options. A cancelled
// picker doesn't dispatch change, so also monitor its open state during preview.
type Show = (value?: string) => void;

const cleanups = new WeakMap<HTMLSelectElement, () => void>();
// True while the canvas shows the option under the pointer.
export const previewsOption = ref(false);

export const vOptionPreview: ObjectDirective<HTMLSelectElement, Show> = {
    mounted(element, binding): void {
        if (! CSS.supports('selector(select:open)')) {
            return;
        }

        let frame = 0;
        let previous: string | undefined;

        function clear(): void {
            cancelAnimationFrame(frame);

            if (previous !== undefined) {
                previewsOption.value = false;
                binding.value();
            }

            previous = undefined;
        }

        function check(): void {
            if (! element.matches(':open')) {
                clear();
            } else {
                frame = requestAnimationFrame(check);
            }
        }

        function hover(event: Event): void {
            const option = event.target;

            if (
                ! (option instanceof HTMLOptionElement) ||
                option.disabled ||
                ! element.matches(':open')
            ) {
                return;
            }

            if (previous === option.value) {
                return;
            }

            cancelAnimationFrame(frame);
            previous = option.value;
            previewsOption.value = true;
            binding.value(previous);
            check();
        }

        element.addEventListener('pointerover', hover);
        element.addEventListener('change', clear);
        element.addEventListener('blur', clear);
        cleanups.set(element, () => {
            clear();
            element.removeEventListener('pointerover', hover);
            element.removeEventListener('change', clear);
            element.removeEventListener('blur', clear);
        });
    },
    beforeUnmount(element): void {
        cleanups.get(element)?.();
        cleanups.delete(element);
    },
};
