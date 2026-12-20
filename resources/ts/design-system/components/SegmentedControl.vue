<script setup lang="ts">
// Arrow keys move focus. Space or Enter activates a choice, including multi-select toggles.
function navigate(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (! ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const group = event.currentTarget as HTMLElement;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>(':scope > button:enabled'));
    const index = buttons.findIndex((button) => button === event.target);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rtl = getComputedStyle(group).direction === 'rtl';
    const step = (event.key === 'ArrowLeft') === rtl ? 1 : - 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
    buttons[next].focus();
}
</script>
<template>
  <div
    class="tabs"
    data-ui="segments"
    role="group"
    @keydown="navigate"
  >
    <slot />
  </div>
</template>
