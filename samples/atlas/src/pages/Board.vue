<script setup lang="ts">
import WelcomeCard from "../components/WelcomeCard.vue"
import { CalendarDays } from 'lucide-vue-next'
import SessionCard from '@/components/SessionCard.vue'
import mark from '@/mark.svg'
withDefaults(defineProps<{ heading?: string; date?: string; showAfternoon?: boolean }>(), {
    heading: 'Studio day',
    date: '14 June',
    showAfternoon: true,
})
</script>
<template>
    <main class="min-h-screen bg-shell p-8">
        <header class="flex items-center justify-between border-b border-ink/15 pb-5">
            <strong class="flex items-center gap-2 text-xl font-semibold tracking-tight"
                ><img :src="mark" alt="" class="size-7" />Atlas</strong
            >
            <span class="text-xs font-medium uppercase tracking-[.18em]">Design sessions</span>
        </header>
        <div class="my-7 flex flex-wrap items-center justify-between gap-2">
            <h1 class="font-display text-[54px] leading-none tracking-[-.05em]" style="padding-top: 10px; padding-right: 10px; padding-bottom: 1px; padding-left: 1px;">{{ heading }}</h1>
            <span class="flex items-center gap-2 text-sm"><CalendarDays :size="16" />{{ date }}</span>
        </div>
        <section class="grid gap-4 sm:grid-cols-2">
            <WelcomeCard />
            <aside class="flex flex-col justify-between gap-6 rounded-2xl bg-moss p-7">
                <div class="flex items-center justify-between text-xs font-semibold uppercase tracking-widest">
                    <span>Field notes</span>
                    <span>01 / 04</span>
                </div>
                <div>
                    <h2 class="font-display text-4xl tracking-tight">Inside the studio</h2>
                    <p class="mt-2 text-sm">Floor 2 · Atlas House · East entrance</p>
                </div>
            </aside>
            <SessionCard :afternoon="false" />
            <SessionCard
                v-if="showAfternoon"
                title="Colour studies"
                host="Alex Vega"
                time="14:30"
                :minutes="60"
                afternoon
            />
        </section>
    </main>
</template>
