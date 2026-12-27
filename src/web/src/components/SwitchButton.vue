<script setup lang="ts">
const on = defineModel<boolean>({ required: true })
defineProps<{ label: string }>()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="on"
    :aria-label="label"
    class="relative h-[30px] w-[50px] flex-none rounded-full transition-colors"
    :class="on ? 'bg-[#12a876]' : 'bg-[#93a3b3]'"
    @click="on = !on"
  >
    <span class="absolute top-[3px] left-[3px] size-6 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/.2)] transition-transform" :class="on ? 'translate-x-5' : ''" />
  </button>
</template>
