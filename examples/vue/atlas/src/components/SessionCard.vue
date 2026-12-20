<script setup lang="ts">
import { ArrowUpRight, Waves, Sun } from 'lucide-vue-next'
withDefaults(
    defineProps<{
        title?: string
        host?: string
        time?: string
        minutes?: number
        afternoon?: boolean
    }>(),
    { title: 'Type in motion', host: 'Lou Martin', time: '10:00', minutes: 45, afternoon: false },
)
</script>
<template>
    <article class="relative isolate overflow-hidden rounded-2xl bg-lagoon p-6 text-shell">
        <div class="absolute -right-7 -top-5 -z-10 rotate-[-18deg] opacity-20">
            <Sun v-if="afternoon" :size="162" :stroke-width="0.8" />
            <Waves v-else :size="168" :stroke-width="0.8" />
        </div>
        <div class="flex items-center justify-between">
            <span
                class="rounded-full px-3 py-1 text-[13px] font-semibold tabular-nums text-ink"
                :class="afternoon ? 'bg-peach' : 'bg-moss'"
                >{{ time }}</span
            >
            <ArrowUpRight :size="23" />
        </div>
        <h2 class="mt-10 truncate font-display text-[32px] leading-tight tracking-tight">{{ title }}</h2>
        <div class="mt-5 flex justify-between border-t border-white/25 pt-4 text-sm">
            <span>{{ host }}</span><span>{{ minutes }} min</span>
        </div>
    </article>
</template>
