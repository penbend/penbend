<script setup lang="ts">
import { inject } from 'vue'
import Track from '@/components/Track.vue'

withDefaults(defineProps<{ showSession?: boolean }>(), { showSession: true })
const event = inject('event', 'Atlas')
</script>

<template>
    <main class="min-h-screen bg-shell p-8 text-ink">
        <header class="mb-6 flex items-center justify-between border-b border-ink/15 pb-5">
            <strong class="text-xl tracking-tight">{{ event }}</strong>
            <span class="text-xs font-medium uppercase tracking-[.18em]">14 June</span>
        </header>
        <Track :show-session="showSession">
            <template #heading>
                <h1 class="font-display text-[44px] leading-none tracking-tight">Closing session</h1>
            </template>
        </Track>
    </main>
</template>
