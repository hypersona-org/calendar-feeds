<script setup lang="ts">
import { usePhone } from '../lib/screen.ts'
import ComingDays from './ComingDays.vue'

defineProps<{ now: Date }>()
const phone = usePhone()
</script>

<template>
  <!-- It shows after a moment, so that someone who is not signed in does not see it flash by. -->
  <main class="late mx-auto w-full max-w-[1200px] px-4 pt-3 pb-7 sm:px-10 sm:pt-[22px] sm:pb-10">
    <span class="sr-only" role="status">Loading</span>
    <h1 class="mx-1 mt-2 mb-5">{{ phone ? 'Coming up' : 'Your coming days' }}</h1>
    <ComingDays :calendars="[]" :now="now" loading />
    <div aria-hidden="true">
      <div class="mx-1 mt-7 mb-3 flex items-center gap-2.5 sm:mt-[34px] sm:mb-3.5"><div class="waiting size-[34px] rounded-[11px]" /><div class="waiting h-5 w-[120px] rounded-lg" /></div>
      <div class="grid gap-3 sm:grid-cols-2 sm:gap-[18px] lg:grid-cols-3">
        <div v-for="card in phone ? 2 : 3" :key="card" class="waiting h-[126px] rounded-[26px] sm:h-[206px]" />
      </div>
    </div>
  </main>
</template>
