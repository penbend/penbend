<script setup lang="ts">
import SessionCard from '@/components/SessionCard.vue';

const showAfternoon = true;
</script>
<template>
  <div>
    <SessionCard />
    <SessionCard
      v-if="showAfternoon"
      title="Colour studies"
      host="Alex Vega"
      :minutes="60"
      afternoon
    />
  </div>
</template>
