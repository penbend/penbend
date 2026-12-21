<script setup lang="ts">
import type { templateDiff } from '../../frameworks/shared/structure';

defineProps<{ changes: ReturnType<typeof templateDiff> }>();
</script>
<template>
  <div
    v-for="change in changes"
    :key="change.id"
    class="diff my-3"
  >
    <div class="muted">
      {{ $t('line2') }} {{ change.line }}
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
