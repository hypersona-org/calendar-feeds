<script setup lang="ts">
defineProps<{ done: number, of: number, label: string }>()
</script>

<template>
  <div role="progressbar" :aria-label="label" aria-valuemin="0" :aria-valuemax="of" :aria-valuenow="done" class="h-[7px] overflow-hidden rounded-full bg-ink/13">
    <!-- Something shows from the first moment on. -->
    <div class="h-full rounded-full bg-(--d) motion-safe:transition-[width] motion-safe:duration-700" :style="{ width: `${Math.max(4, 100 * done / of)}%` }" />
  </div>
</template>
