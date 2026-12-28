<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Calendar } from '../../../shared/api.ts'
import { comingDays, dateWords, lastDayOf } from '../lib/days.ts'
import { usePhone } from '../lib/screen.ts'

const props = defineProps<{
  calendars: Calendar[]
  now: Date
  /** The first page shows five days from tomorrow, and no more. */
  example?: boolean
  /** The events are not known yet. */
  loading?: boolean
  /** How many days a phone lists at first. */
  first?: number
}>()

const phone = usePhone()
const MOST = 5
const listed = ref(props.first ?? 4)
const week = computed(() => props.example ? comingDays(props.calendars, props.now, 5, 1) : comingDays(props.calendars, props.now, 7))
const list = computed(() => comingDays(props.calendars, props.now, listed.value))
</script>

<template>
  <div v-if="phone" class="card px-[18px] py-2">
    <div v-for="(day, index) in list.days" :key="index" class="flex gap-[18px] py-3 not-first:border-t not-first:border-line">
      <div class="w-[52px] text-sm font-semibold text-muted">{{ day.name }}<div class="number text-[28px] text-ink">{{ day.number }}</div></div>
      <div class="grid min-w-0 flex-1 content-start gap-[7px]">
        <!-- What takes several days is said once, on its first day in the list. -->
        <div v-for="bar in list.bars.filter(({ from }) => from === index)" :key="bar.key" class="event" :class="bar.colour">
          {{ bar.title }}<template v-if="bar.to > bar.from">, until {{ dateWords(lastDayOf(bar).toISOString()) }}</template>
        </div>
        <div v-for="event in day.events" :key="event.key" class="event flex gap-2.5" :class="event.colour">
          <time class="m-0! min-w-10">{{ event.time }}</time>{{ event.title }}
        </div>
        <div v-if="loading" class="waiting my-1 h-[38px] rounded-xl" :class="['w-4/5', 'w-3/5', 'w-9/10', 'w-1/2'][index % 4]" />
      </div>
    </div>
    <button v-if="listed < 28 && !example && !loading" type="button" class="block w-full pt-3 pb-2 text-center font-[650] text-go" @click="listed = Math.min(28, listed + 7)">Show more days</button>
  </div>

  <div v-else class="relative grid" :class="example ? 'grid-cols-5' : 'card grid-cols-7 p-2.5'" :style="{ gridTemplateRows: `${'auto '.repeat(week.lanes + 1)}1fr` }">
    <div v-if="week.days[0]?.today" class="col-start-1 row-[1/-1] rounded-[20px] bg-soft" />
    <div v-for="(day, index) in week.days" :key="day.name" class="relative row-start-1 px-[9px] pt-4 pb-[7px]" :style="{ gridColumn: index + 1 }">
      <div class="pl-1.5 text-sm font-semibold text-muted">{{ day.name }}</div>
      <div class="number mt-[3px] ml-1.5 text-4xl">{{ day.number }}</div>
    </div>
    <div v-for="bar in week.bars" :key="bar.key" class="bar relative mx-[9px] mb-[7px]" :class="bar.colour" :title="bar.title" :style="{ gridColumn: `${bar.from + 1} / ${bar.to + 2}`, gridRow: bar.lane + 2 }">{{ bar.title }}</div>
    <div v-for="(day, index) in week.days" :key="day.number" class="relative grid min-h-[142px] content-start gap-[7px] px-[9px] pt-[7px] pb-[18px]" :style="{ gridColumn: index + 1, gridRow: week.lanes + 2 }">
      <div v-for="event in day.events.slice(0, MOST)" :key="event.key" class="event" :class="event.colour"><time>{{ event.time }}</time>{{ event.title }}</div>
      <template v-if="loading"><div v-for="block in index % 3 === 2 ? 2 : 1" :key="block" class="waiting h-[52px] rounded-xl" /></template>
      <div v-if="day.events.length > MOST" class="pl-2.5 text-sm font-[650] text-muted">and {{ day.events.length - MOST }} more</div>
    </div>
  </div>
</template>
