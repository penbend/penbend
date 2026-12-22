<script setup lang="ts">
import { Bookmark, MapPin } from '@lucide/vue';

// This file can be copied into an exported project on its own.
defineProps<{
    title: string;
    country: string;
    photo: string;
    bookmark: string;
    x: string;
    y: string;
    radius: string;
    width: string;
    height: string;
}>();
</script>

<template>
  <section
    class="place"
    :style="{ left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' }"
  >
    <div
      class="photo"
      :style="{ backgroundImage: 'url(/photos/' + photo + '.svg)', borderRadius: radius === 'auto' ? undefined : radius }"
    >
      <Bookmark
        v-if="bookmark === 'yes'"
        :size="21"
      />
    </div>
    <h2>{{ title }}</h2>
    <p><MapPin :size="14" />{{ country }}</p>
  </section>
</template>

<style scoped>
.place {
    --image-radius: var(--card-radius);
    --label-size: 23px;
    --label-gap: 12px;
    position: absolute;
    display: flex;
    flex-direction: column;
}
.photo {
    flex: 1;
    background-position: center;
    background-size: cover;
    border-radius: var(--image-radius);
}
.photo svg {
    float: right;
    margin: 14px;
    color: var(--paper);
    filter: drop-shadow(0 1px 3px var(--shadow-popup));
}
h2 {
    margin: var(--label-gap) 0 5px;
    font: var(--label-size) Georgia;
    letter-spacing: -0.03em;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
p {
    display: flex;
    gap: 5px;
    align-items: center;
    opacity: 0.72;
    margin: 0;
}
</style>
