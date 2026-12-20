<script setup lang="ts">
import TripPass from '../components/TripPass.vue'
withDefaults(defineProps<{ heading?: string; showSecond?: boolean }>(), {
    heading: 'A weekend away',
    showSecond: true,
})
</script>
<template>
    <main>
        <small>Weekend &nbsp; / &nbsp; Portugal</small>
        <h1>{{ heading }}</h1>
        <section>
            <TripPass />
            <TripPass v-if="showSecond" destination="Porto" route="OPO" :price="112" :direct="false" />
        </section>
    </main>
</template>
<style scoped>
main {
    padding: 40px;
    background: var(--paper);
    color: var(--pine);
    min-height: 100vh;
    box-sizing: border-box;
}
small {
    font:
        600 12px Arial,
        sans-serif;
    letter-spacing: 0.12em;
    text-transform: uppercase;
}
h1 {
    margin: 20px 0 36px;
    font:
        normal 56px/1.1 Georgia,
        serif;
    letter-spacing: -0.05em;
}
section {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 18px;
}
section article:nth-child(2) {
    background: #344c70;
}
</style>
