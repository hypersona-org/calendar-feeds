<script setup lang="ts">
import type { Source } from '../../../shared/api.ts'
import { SOURCE_NAMES, SOURCES } from '../lib/sources.ts'
import SourceMark from './SourceMark.vue'

defineProps<{ picked?: Source | undefined }>()
const emit = defineEmits<{ pick: [source: Source] }>()
</script>

<template>
  <div class="grid grid-cols-2 gap-[9px] sm:grid-cols-4 sm:gap-3">
    <button v-for="source in SOURCES" :key="source" type="button" :aria-pressed="picked === source" class="flex items-center gap-2.5 rounded-[20px] px-3 py-2.5 text-[15px] font-[650] sm:flex-col sm:gap-[9px] sm:px-2.5 sm:pt-4 sm:pb-3.5 sm:text-center" :class="picked === source ? 'bg-ink text-white' : 'bg-soft'" @click="emit('pick', source)">
      <SourceMark :source="source" large />{{ SOURCE_NAMES[source] }}
    </button>
  </div>
</template>
