<script setup lang="ts">
import SessionCard from '@/components/SessionCard.vue'

defineProps<{ showSession: boolean }>()
</script>

<template>
    <section class="grid gap-5">
        <slot name="heading" />
        <SessionCard
            v-if="showSession"
            title="Making waves"
            time="16:00"
            host="Iris Lane"
            :minutes="75"
        />
        <p v-else class="text-sm">Registration opens in June.</p>
    </section>
</template>
