<script setup lang="ts">
import { BriefcaseBusiness, House, User } from '@lucide/vue'
import { computed } from 'vue'

const props = defineProps<{ name: string }>()

// Hypersona does not tell an app which icon a person chose, so the mark follows from the name.
const look = computed(() => {
  if (/family|home/iu.test(props.name)) return { icon: House, colour: 'bg-[#bfe0cd]' }
  if (/work/iu.test(props.name)) return { icon: BriefcaseBusiness, colour: 'bg-[#bcdcf3]' }
  return { icon: User, colour: 'bg-[#ffce93]' }
})
</script>

<template>
  <span class="grid size-[26px] flex-none place-items-center rounded-[9px] text-[#251540] [&_svg]:size-[15px]" :class="look.colour" aria-hidden="true">
    <component :is="look.icon" />
  </span>
</template>
