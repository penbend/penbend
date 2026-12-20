<template>
  <div
    :class="{ 'lg:grid-cols-2': $slots.media }"
    class="grid h-dvh w-full overflow-auto bg-canvas text-body text-ink scheme-dark select-text"
  >
    <div class="flex min-w-0 flex-col px-8 py-7 sm:px-12 sm:py-10">
      <header class="flex items-center justify-between gap-4">
        <slot name="header" />
      </header>
      <main
        class="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center py-14"
        data-ui="main"
      >
        <slot />
      </main>
      <footer class="flex items-center">
        <slot name="footer" />
      </footer>
    </div>
    <div
      v-if="$slots.media"
      aria-hidden="true"
      class="sticky top-0 hidden h-dvh py-5 pr-5 lg:block"
    >
      <div class="h-full overflow-hidden rounded-2xl">
        <slot name="media" />
      </div>
    </div>
  </div>
</template>
