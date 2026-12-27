<script setup lang="ts">
import { Sparkles } from '@lucide/vue'
import { ref } from 'vue'
import { HOLIDAYS_LINK, type Colour, type Source } from '../../../shared/api.ts'
import { comingDays } from '../lib/days.ts'
import { usePhone } from '../lib/screen.ts'
import PasteField from './PasteField.vue'
import SourcePicker from './SourcePicker.vue'

const props = defineProps<{ now: Date }>()
const emit = defineEmits<{ add: [start: { link?: string, source?: Source }] }>()

const phone = usePhone()
const link = ref('')
const days = comingDays([], props.now, 7).days
const PLACES: Colour[][] = [['orange'], ['blue'], ['sun', 'pink'], ['blue'], ['green'], ['pink', 'green'], ['sun']]
const WIDTHS = ['w-[70%]', 'w-[90%]', 'w-[55%]']

function add(text: string): void {
  link.value = ''
  emit('add', { link: text })
}
</script>

<template>
  <main class="mx-auto w-full max-w-[1000px] px-4 pt-3 pb-7 sm:px-10 sm:pt-[22px] sm:pb-10">
    <div class="mt-3.5 mb-[26px] text-center sm:mt-[22px]">
      <h1 class="text-[37px] sm:text-[52px]">Which calendar comes first?</h1>
      <p class="mt-2.5 text-lg text-muted">Paste its link and see it fill your days.</p>
    </div>
    <div class="card relative z-1 p-4 sm:p-[26px]">
      <PasteField v-model="link" @done="add" />
      <div class="label sm:pt-5">Where do I find the link?</div>
      <SourcePicker @pick="emit('add', { source: $event })" />
    </div>
    <!-- The days that wait for a calendar. -->
    <div class="mt-4 rounded-[26px] bg-white/55 px-[18px] py-1 sm:-mt-[30px] sm:grid sm:grid-cols-7 sm:px-2.5 sm:pt-11 sm:pb-0" aria-hidden="true">
      <div v-for="(day, index) in phone ? days.slice(0, 3) : days" :key="index" class="flex gap-[18px] py-3 not-first:border-t not-first:border-line sm:block sm:min-h-[200px] sm:border-0! sm:px-[9px] sm:pt-4">
        <div class="w-[52px] text-sm font-semibold text-muted sm:pl-1.5">{{ day.name }}<div class="number text-[28px] text-ink opacity-35 sm:mt-[3px] sm:text-4xl">{{ day.number }}</div></div>
        <div class="grid flex-1 content-center gap-[7px] sm:mt-3.5">
          <div v-for="colour in phone ? PLACES[index]!.slice(0, 1) : PLACES[index]" :key="colour" class="h-11 rounded-xl border-2 border-dashed border-(--c) opacity-75" :class="[colour, phone ? WIDTHS[index] : '']" />
        </div>
      </div>
    </div>
    <div class="mt-[26px] flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:gap-3">
      <span class="text-muted">No link at hand?</span>
      <button type="button" class="btn btn-quiet" @click="add(HOLIDAYS_LINK)"><Sparkles />Try it with Belgian public holidays</button>
    </div>
  </main>
</template>
