import { h, vModelDynamic, withDirectives } from 'vue';

import type {
    FunctionalComponent,
    InputHTMLAttributes,
    ObjectDirective,
    SelectHTMLAttributes,
    TextareaHTMLAttributes,
} from 'vue';

interface Binding {
    variant?: 'compact' | 'bare' | 'field';
    modelValue?: unknown;
    modelModifiers?: Record<string, boolean>;
}

const typing = new WeakSet<HTMLElement>();

function isAllSelected(field: HTMLInputElement | HTMLTextAreaElement): boolean {
    return !! field.value && field.selectionStart === 0 && field.selectionEnd === field.value.length;
}

// A preview that reports new sizes draws the fields of the inspector again, and Vue then writes
// each saved value again. Keep the text that the user types until that value itself changes.
const savedValue: ObjectDirective<HTMLInputElement | HTMLTextAreaElement, unknown> = {
    created(field) {
        field.addEventListener('input', () => typing.add(field));
        field.addEventListener('change', () => typing.delete(field));
        field.addEventListener('blur', () => typing.delete(field));
    },
    beforeMount(field, { value }) {
        field.value = String(value ?? '');
    },
    updated(field, { value, oldValue }) {
        const text = String(value ?? '');

        if (field.value !== text && (value !== oldValue || ! typing.has(field))) {
            // A new value drops the selection, and the next number would come behind the old one.
            const isSelected = field.matches(':focus') && isAllSelected(field);
            field.value = text;

            if (isSelected) {
                field.select();
            }
        }
    },
};

// Single native roots keep element refs, selection and inspector directives intact.
// Use Vue's own model binding for IME composition, checkbox arrays and typed options.
function control<T extends { class?: unknown }>(
    tag: 'input' | 'select' | 'textarea',
): FunctionalComponent<T & Binding> {
    const component: FunctionalComponent<T & Binding> = (props, { slots }) => {
        const { variant = 'compact', modelValue, modelModifiers = {}, ...attributes } = props;
        const saved = tag !== 'select' && ! ('modelValue' in props) && 'value' in props;

        if (saved) {
            // Vue writes this attribute on each draw, so only the directive gets it.
            delete (attributes as { value?: unknown }).value;
        }

        const node = h(
            tag,
            {
                ...attributes,
                'data-ui': variant === 'field' ? tag + '-field' : tag,
                class: [variant === 'compact' && 'control', props.class],
            },
            slots.default?.(),
        );

        if (saved) {
            return withDirectives(node, [[savedValue, props.value]]);
        }

        return 'modelValue' in props
            ? withDirectives(node, [[vModelDynamic, modelValue, undefined, modelModifiers]])
            : node;
    };

    component.inheritAttrs = false;

    return component;
}

export const InputControl = control<InputHTMLAttributes>('input');
export const SelectControl = control<SelectHTMLAttributes>('select');
export const TextareaControl = control<TextareaHTMLAttributes>('textarea');

// New contents from outside must not replace the text that a person types. A checkbox keeps the
// focus after a click, but nobody types in it.
export function typingField(): Element | undefined {
    const active = document.activeElement;
    const isText = active?.matches(
        'input:not([type=checkbox], [type=radio], [type=range]), textarea, [contenteditable="true"]',
    );

    return isText ? active! : undefined;
}
