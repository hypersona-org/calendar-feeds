<script setup lang="ts">
import { SOURCE_CODE } from '../lib/addresses.ts'
</script>

<template>
  <footer class="flex justify-center gap-[26px] pt-3.5 pb-[34px] text-sm text-muted">
    <a href="/legal/privacy">Privacy</a>
    <a href="/legal/terms">Terms</a>
    <a :href="SOURCE_CODE">Source code</a>
  </footer>
</template>
