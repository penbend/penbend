<script setup lang="ts">
import type { SourceChange } from '../../frameworks/shared/nested';

defineProps<{ changes: SourceChange[] }>();
</script>
<template>
  <div
    v-for="change in changes"
    :key="change.id"
    class="diff my-3"
  >
    <div class="muted">
      {{ change.path }} {{ $t('line2') }} {{ change.line }}
    </div>
    <pre
      v-if="change.before"
      class="removed"
    >{{ $t('subtract') }} {{ change.before }}</pre>
    <pre
      v-if="change.after"
      class="added"
    >+ {{ change.after }}</pre>
  </div>
</template>
