<script setup lang="ts">
import { Folder, Link, Moon } from '@lucide/vue'
import type { Calendar, Colour, Source } from '../../../shared/api.ts'
import { SIGN_IN } from '../lib/addresses.ts'
import { exampleCalendars } from '../lib/example.ts'
import { usePhone } from '../lib/screen.ts'
import ComingDays from './ComingDays.vue'
import PersonaMark from './PersonaMark.vue'
import SourceMark from './SourceMark.vue'

const props = defineProps<{ now: Date }>()
const phone = usePhone()

const PLACES: { colour: Colour, source: Source, name: string, place: string }[] = [
  { colour: 'blue', source: 'google', name: 'Sam’s agenda', place: 'Google' },
  { colour: 'pink', source: 'web', name: 'School calendar', place: 'School website' },
  { colour: 'orange', source: 'web', name: 'Running club', place: 'Club website' },
  { colour: 'green', source: 'apple', name: 'Shared family', place: 'Apple' },
]
const calendars: Calendar[] = exampleCalendars(props.now)
</script>

<template>
  <main>
    <div class="px-5 pt-[26px] text-center sm:px-6 sm:pt-[38px]">
      <h1 class="mx-auto max-w-[840px] text-[43px] sm:text-[68px]">Every calendar you have, in one place you own</h1>
      <p class="mx-auto mt-[18px] mb-[26px] max-w-[560px] text-[17px] text-muted sm:text-xl">Paste a link once. Work, school, the club and the family stay up to date in your Hypersona, also while you’re away.</p>
      <a :href="SIGN_IN" class="btn h-[54px] rounded-xl bg-[#7c5cbf] px-[26px] font-hypersona text-[17px] font-semibold text-[#fef9f6]"><img src="/hypersona.svg" alt="" width="27" height="21">Connect with Hypersona</a>
    </div>

    <div v-if="phone" class="px-4 pt-[34px]" aria-hidden="true">
      <div class="grid grid-cols-2 gap-2.5">
        <div v-for="one in PLACES" :key="one.name" class="flex h-[62px] items-center gap-[9px] rounded-[20px] bg-(--bar) px-3 text-[15px] leading-tight font-[650] text-white" :class="one.colour"><SourceMark :source="one.source" />{{ one.name }}</div>
      </div>
      <svg viewBox="0 0 358 74" class="-mt-0.5 -mb-1.5 h-auto! w-full!" fill="none" stroke-width="13"><path d="M50 0C50 48 122 26 122 74" stroke="#c84f0b" /><path d="M130 0C130 40 160 34 160 74" stroke="#2c68fd" /><path d="M228 0C228 40 198 34 198 74" stroke="#d02f6b" /><path d="M308 0C308 48 236 26 236 74" stroke="#0b8259" /></svg>
      <div class="relative"><ComingDays :calendars="calendars" :now="now" example /></div>
    </div>
    <div v-else class="mx-auto mt-11 max-w-[1120px] overflow-x-clip px-4" aria-hidden="true">
      <div class="relative h-[400px] w-[1088px]">
        <svg viewBox="0 0 1088 400" class="absolute inset-0 h-[400px]! w-[1088px]!" fill="none" stroke-width="16"><path d="M220 45C330 45 300 158 410 158" stroke="#2c68fd" /><path d="M220 148C320 148 310 186 410 186" stroke="#d02f6b" /><path d="M220 252C320 252 310 214 410 214" stroke="#c84f0b" /><path d="M220 355C330 355 300 242 410 242" stroke="#0b8259" /></svg>
        <div class="absolute inset-y-2 left-0 grid w-[236px] content-between">
          <div v-for="one in PLACES" :key="one.name" class="flex h-[74px] items-center gap-3 rounded-3xl bg-(--bar) px-4 leading-tight font-[650] text-white" :class="one.colour"><SourceMark :source="one.source" /><span>{{ one.name }}<small class="block text-[13.5px] font-medium">{{ one.place }}</small></span></div>
        </div>
        <div class="card absolute inset-y-0 right-0 left-[380px] overflow-hidden px-5 py-[22px]">
          <div class="flex items-center gap-4 px-2"><h3 class="flex-1 text-2xl">Your coming days</h3><span v-for="name in ['Personal', 'Family']" :key="name" class="flex items-center gap-[7px] text-sm font-[650]"><PersonaMark :name="name" />{{ name }}</span></div>
          <ComingDays :calendars="calendars" :now="now" example />
        </div>
      </div>
    </div>

    <ol class="mx-auto mt-9 grid max-w-[1120px] grid-cols-[minmax(0,1fr)] gap-3.5 px-4 mb-6 sm:mt-[72px] sm:mb-12 sm:grid-cols-3 sm:gap-5 [&>li]:rounded-[28px] [&>li]:bg-white [&>li]:px-6 [&>li]:pt-6 [&>li]:pb-[26px] [&>li]:shadow-[0_14px_40px_rgb(12_35_64/.06)] [&_p]:mt-[5px] [&_p]:text-muted">
      <li>
        <div class="mb-[18px] grid content-center sm:h-[124px]" aria-hidden="true"><div class="flex h-14 min-w-0 items-center gap-[13px] rounded-[17px] border-[2.5px] border-ink px-5 text-[15px]"><Link /><span class="truncate">webcal://school.example/agenda</span></div></div>
        <h3>Paste a link</h3>
        <p>We show you where to find it, for Google, Outlook, Apple and others.</p>
      </li>
      <li>
        <div class="mb-[18px] grid content-center gap-2 sm:h-[124px]" aria-hidden="true">
          <div class="grid grid-cols-2 gap-2.5"><div class="choice"><PersonaMark name="Personal" />Personal</div><div class="choice bg-soft shadow-[inset_0_0_0_2.5px_var(--color-ink)]"><PersonaMark name="Family" />Family</div></div>
          <div class="flex h-[46px] items-center gap-[11px] rounded-[17px] px-[15px] font-[550] shadow-[inset_0_0_0_1.5px_var(--color-line)]"><Folder />School</div>
        </div>
        <h3>Choose where it goes</h3>
        <p>Family things with family, work with work.</p>
      </li>
      <li>
        <div class="mb-[18px] grid content-center gap-2 sm:h-[124px]" aria-hidden="true">
          <div class="event pink px-[15px] py-3 text-[15px]"><time><s>15:00</s> 16:00</time>School play</div>
          <div class="flex items-center gap-[7px] pl-1 text-sm font-[650]"><Moon />Moved while you were away</div>
        </div>
        <h3>It looks after itself</h3>
        <p>Chronicle, Recall and your assistants always see the latest.</p>
      </li>
    </ol>
  </main>
</template>
