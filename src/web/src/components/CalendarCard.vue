<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import type { Calendar } from '../../../shared/api.ts'
import { busyDays, busyWords, lastUpdatedWords, many, updatedWords, whenWords } from '../lib/days.ts'
import { usePhone } from '../lib/screen.ts'
import ProgressBar from './ProgressBar.vue'
import SourceMark from './SourceMark.vue'

const props = defineProps<{ calendar: Calendar, now: Date, added?: boolean }>()
const emit = defineEmits<{ open: [], resume: [] }>()

const busy = computed(() => busyDays(props.calendar.coming, props.now))
const phone = usePhone()
/** Its first events are still to come. */
const filling = computed(() => props.calendar.busy && props.calendar.updated === undefined)
const status = computed(() => {
  if (filling.value && !phone.value && props.calendar.written) return many(props.calendar.written.of, 'event')
  if (props.calendar.busy) return busyWords(props.calendar)
  if (props.added) return 'Added just now'
  if (props.calendar.state === 'paused') return 'Paused'
  if (props.calendar.state === 'needs_link') return lastUpdatedWords(props.calendar.updated)
  return updatedWords(props.calendar.updated, props.now)
})
</script>

<template>
  <article class="tinted relative flex flex-col rounded-[26px] p-[18px] sm:min-h-[206px] sm:p-5" :class="[calendar.state === 'paused' ? 'grey' : calendar.colour, added ? 'shadow-[0_0_0_4px_#fff,0_0_0_7px_var(--c)]' : '']">
    <div class="grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-x-3">
      <SourceMark :source="calendar.source" />
      <div class="min-w-0 sm:col-span-3 sm:row-start-2 sm:mt-3.5">
        <h3 class="truncate sm:text-[22px]">
          <!-- The whole card opens the calendar. -->
          <a :href="`/calendars/${calendar.id}`" class="after:absolute after:inset-0 after:rounded-[26px]" @click.prevent="emit('open')">{{ calendar.name }}</a>
        </h3>
        <div class="mt-[3px] text-sm">{{ status }}</div>
      </div>
      <span v-if="calendar.state === 'needs_link'" class="rounded-full bg-white px-3 py-[5px] text-sm font-[650] max-sm:col-span-3 max-sm:mt-3 max-sm:justify-self-start sm:col-start-3 sm:row-start-1">Needs a new link</span>
      <button v-else-if="calendar.state === 'paused'" type="button" class="btn btn-quiet relative z-1 h-10 sm:hidden" @click="emit('resume')">Resume</button>
      <ChevronRight v-else class="sm:col-start-3 sm:row-start-1" />
      <ChevronRight v-if="calendar.state === 'paused'" class="max-sm:hidden sm:col-start-3 sm:row-start-1" />
    </div>

    <div v-if="calendar.state === 'paused'" class="mt-auto pt-[18px] max-sm:hidden">
      <button type="button" class="btn btn-quiet relative z-1 h-10" @click="emit('resume')">Resume</button>
    </div>
    <template v-else-if="filling">
      <div class="mt-auto max-sm:mt-[13px] max-sm:rounded-[14px] max-sm:bg-white/60 max-sm:p-[13px] sm:pt-[18px]">
        <div class="mb-[9px] text-sm opacity-85 max-sm:hidden">Adding its events</div>
        <ProgressBar v-bind="calendar.written ?? { done: 0, of: 1 }" :label="`Adding the events of ${calendar.name}`" />
      </div>
    </template>
    <template v-else>
      <div class="mt-auto hidden items-end gap-3.5 pt-[18px] sm:flex">
        <div class="min-w-0 flex-1">
          <template v-if="calendar.next"><div class="text-sm opacity-85">{{ whenWords(calendar.next, now) }}</div><b class="block truncate font-bold">{{ calendar.next.title }}</b></template>
          <div v-else class="text-sm">{{ calendar.unread ? 'We can’t show the events right now' : 'Nothing planned' }}</div>
        </div>
        <div class="grid grid-cols-[repeat(7,8px)] gap-[5px]" aria-hidden="true">
          <span v-for="(is, day) in busy" :key="day" class="size-2 rounded-[3px]" :class="is ? 'bg-(--c)' : 'bg-(--d) opacity-16'" />
        </div>
      </div>
      <div v-if="calendar.next" class="mt-[13px] flex justify-between gap-2.5 rounded-[14px] bg-white/60 px-[13px] py-[9px] text-sm sm:hidden">
        <b class="truncate font-[650]">{{ calendar.next.title }}</b><span class="flex-none">{{ whenWords(calendar.next, now) }}</span>
      </div>
      <div v-else-if="calendar.unread" class="mt-[13px] rounded-[14px] bg-white/60 px-[13px] py-[9px] text-sm sm:hidden">We can’t show the events right now</div>
    </template>
  </article>
</template>
