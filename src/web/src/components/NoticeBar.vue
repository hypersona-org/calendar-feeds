<script setup lang="ts">
defineProps<{ title: string, text: string }>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-[15px] rounded-[22px] bg-[#ffefd6] py-4 pr-[18px] pl-5 text-[#7a4100] [&>svg]:size-6" role="status">
    <slot name="icon" />
    <div class="min-w-0 flex-1 basis-[200px]">
      <b class="font-bold">{{ title }}</b>
      <div class="text-sm">{{ text }}</div>
    </div>
    <slot />
  </div>
</template>
