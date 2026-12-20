<script setup lang="ts">
import '../theme.css'

withDefaults(
    defineProps<{
        destination?: string
        route?: string
        price?: number
        direct?: boolean
    }>(),
    {
        destination: 'Lisbon',
        route: 'LIS',
        price: 89,
        direct: true,
    },
)
</script>
<template>
    <article>
        <header>
            <span>✳ Weekend</span><strong>{{ route }}</strong>
        </header>
        <h2>{{ destination }}</h2>
        <footer>
            <span>{{ direct ? 'Nonstop' : 'One stop' }}</span>
            <b>€{{ price }} ↗</b>
        </footer>
    </article>
</template>
<style scoped>
article {
    box-sizing: border-box;
    container-type: inline-size;
    overflow: hidden;
    position: relative;
    isolation: isolate;
    border-radius: 20px;
    padding: 24px;
    font:
        500 15px Arial,
        sans-serif;
    background: var(--pine);
    color: var(--paper);
}
article::before {
    content: '';
    position: absolute;
    inset: -60% -34% auto auto;
    width: 80%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: repeating-radial-gradient(circle, #ffffff20 0 1px, transparent 2px 9px);
    z-index: -1;
}
header,
footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
header {
    font-weight: 600;
    letter-spacing: -0.03em;
}
strong {
    font: 13px monospace;
    letter-spacing: 0.1em;
    color: var(--lemon);
}
h2 {
    font:
        normal clamp(32px, 17cqw, 65px)/1.1 Georgia,
        serif;
    margin: 34px 0 20px;
    letter-spacing: -0.05em;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
}
footer {
    border-top: 1px dashed #ffffff60;
    padding-top: 16px;
}
footer span {
    color: var(--mint);
    font-size: 14px;
}
b {
    background: var(--lemon);
    color: var(--pine);
    border-radius: 30px;
    padding: 9px 16px;
    font:
        600 16px Arial,
        sans-serif;
}
</style>
