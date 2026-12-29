<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '../controls';
import { type Info } from './files';
import { reportAddress } from './report';

// The version, and the place to report a problem.
const props = defineProps<{ info: Info; error?: string }>();
const address = computed(() =>
    reportAddress({ ...props.info, errors: props.error ? [props.error] : [] }),
);
</script>
<template>
  <span class="flex items-center gap-3 text-muted">
    {{ $t('localVersion', { version: info.version }) }}
    <Button
      size="sm"
      variant="link"
      :href="address"
      target="_blank"
      rel="noopener"
    >
      {{ $t('reportProblem') }}
    </Button>
  </span>
</template>
