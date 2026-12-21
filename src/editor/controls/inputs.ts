import { h, vModelDynamic, withDirectives } from 'vue';

import type {
    FunctionalComponent,
    InputHTMLAttributes,
    SelectHTMLAttributes,
    TextareaHTMLAttributes,
} from 'vue';

interface Binding {
    variant?: 'compact' | 'bare' | 'field';
    modelValue?: unknown;
    modelModifiers?: Record<string, boolean>;
}

// Single native roots keep element refs, selection and inspector directives intact.
// Use Vue's own model binding for IME composition, checkbox arrays and typed options.
function control<T extends { class?: unknown }>(
    tag: 'input' | 'select' | 'textarea',
): FunctionalComponent<T & Binding> {
    const component: FunctionalComponent<T & Binding> = (props, { slots }) => {
        const { variant = 'compact', modelValue, modelModifiers = {}, ...attributes } = props;
        const node = h(
            tag,
            {
                ...attributes,
                'data-ui': variant === 'field' ? tag + '-field' : tag,
                class: [variant === 'compact' && 'control', props.class],
            },
            slots.default?.(),
        );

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
