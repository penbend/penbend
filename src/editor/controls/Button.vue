<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue';

const variants = {
    primary: 'bg-accent text-on-accent hover:bg-accent-hover active:bg-accent',
    secondary: 'border border-line bg-surface text-ink hover:bg-raised',
    ghost: 'text-muted hover:bg-white/5 hover:text-ink',
    link: 'text-accent hover:text-accent-hover hover:underline underline-offset-4',
};
const sizes = {
    sm: 'h-control-sm text-caption',
    md: 'h-control text-ui',
    lg: 'h-control-lg text-body',
};

const props = withDefaults(
    defineProps<{
        variant?: keyof typeof variants;
        size?: keyof typeof sizes;
        type?: 'button' | 'submit' | 'reset';
        href?: string;
        align?: 'center' | 'start';
        iconOnly?: boolean;
        loading?: boolean;
        disabled?: boolean;
    }>(),
    { variant: 'primary', size: 'md', type: 'button' },
);

function guard(event: MouseEvent): void {
    if (props.loading || props.disabled) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}
</script>

<template>
  <component
    :is="href === undefined ? 'button' : 'a'"
    :aria-busy="loading || undefined"
    :aria-disabled="disabled || loading || undefined"
    :class="[
      variants[variant],
      align === 'start' ? 'justify-start' : 'justify-center',
      sizes[size],
      iconOnly ? 'aspect-square' : variant === 'link' ? '' : 'px-4',
      disabled && !loading && 'opacity-50',
    ]"
    :disabled="href === undefined && (disabled || loading)"
    :href="!disabled && !loading ? href : undefined"
    :type="href === undefined ? type : undefined"
    class="relative inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-control font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-disabled:cursor-default motion-reduce:transition-none [&_svg]:size-5 [&_svg]:shrink-0"
    data-ui="button"
    @click="guard"
  >
    <span
      :class="{ 'opacity-0': loading }"
      class="inline-flex items-center gap-2.5"
    >
      <slot />
    </span>
    <LoaderCircle
      v-if="loading"
      aria-hidden="true"
      class="absolute motion-safe:animate-spin"
    />
  </component>
</template>
