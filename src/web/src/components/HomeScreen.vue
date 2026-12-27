<script setup lang="ts">
import { ArrowUpRight, Check, House, Plus, Unlink } from '@lucide/vue'
import { computed } from 'vue'
import type { Calendar, Home } from '../../../shared/api.ts'
import { CHRONICLE, connectAddress } from '../lib/addresses.ts'
import { dateWords } from '../lib/days.ts'
import { usePhone } from '../lib/screen.ts'
import CalendarCard from './CalendarCard.vue'
import ComingDays from './ComingDays.vue'
import NoticeBar from './NoticeBar.vue'
import PersonaMark from './PersonaMark.vue'

const props = defineProps<{ home: Home, now: Date, added?: string | undefined, missed?: string | undefined }>()
const emit = defineEmits<{ add: [], open: [id: string], resume: [id: string] }>()

const phone = usePhone()
const groups = computed(() => props.home.personas
  .map(persona => ({
    persona,
    // A calendar that was just added stands first.
    calendars: props.home.calendars.filter(calendar => calendar.persona === persona.id).sort((a, b) => Number(b.id === props.added) - Number(a.id === props.added)),
  }))
  .filter(({ persona, calendars }) => persona.connected || calendars.length > 0))
const canAdd = computed(() => !props.added && props.home.personas.some(({ connected }) => connected))
const broken = computed(() => props.home.calendars.filter(({ state }) => state === 'needs_link'))
// A persona without calendars is only missed right after connecting it, or when there is no other to add one to.
const lost = computed(() => props.home.personas.filter(({ connected }) => !connected)
  .map(persona => ({ persona, calendars: props.home.calendars.filter(calendar => calendar.persona === persona.id) }))
  .filter(({ persona, calendars }) => calendars.length > 0 || persona.id === props.missed || !props.home.personas.some(({ connected }) => connected)))
const isNew = computed(() => props.home.calendars.find(({ id }) => id === props.added))
const following = computed(() => props.home.calendars.filter(({ state }) => state !== 'paused' && state !== 'waiting'))

function nameOf(id: string): string {
  return props.home.personas.find(persona => persona.id === id)?.name ?? ''
}

/** Hypersona shows the switch off to who took the access back before, and without it nothing can be updated. */
const SWITCH = 'In Hypersona, switch on “Works while you’re away”.'

function waiting(calendars: Calendar[]): string {
  if (calendars.length === 0) return `Its calendars can’t be updated yet. ${SWITCH}`
  const all = calendars.map(({ name }) => name)
  return `${new Intl.ListFormat('en-GB').format(all)} ${all.length === 1 ? 'waits' : 'wait'} until you connect it again. ${SWITCH}`
}
</script>

<template>
  <main class="mx-auto w-full max-w-[1200px] px-4 pt-3 pb-7 sm:px-10 sm:pt-[22px] sm:pb-10">
    <div v-if="isNew" class="mb-5 flex flex-wrap items-center gap-3.5 rounded-[22px] bg-ink py-[13px] pr-3.5 pl-[18px] text-white" role="status">
      <span class="grid size-[34px] flex-none place-items-center rounded-[11px] bg-(--c) text-ink" :class="isNew.colour"><Check /></span>
      <div class="min-w-0 flex-1 basis-[200px]"><b class="font-bold">{{ isNew.name }} is in your {{ nameOf(isNew.persona) }} persona</b><div class="text-sm opacity-80">From now on it updates every hour, also while you’re away.</div></div>
      <a :href="CHRONICLE" class="btn h-[42px] bg-white/16 max-sm:w-full">See it in Chronicle <ArrowUpRight /></a>
    </div>
    <div v-if="broken.length || lost.length" class="mb-6 grid grid-cols-[minmax(0,1fr)] gap-3">
      <NoticeBar v-for="calendar in broken" :key="calendar.id" :title="`${calendar.name} needs a new link`" :text="`${calendar.updated ? `The old link stopped working on ${dateWords(calendar.updated)}.` : 'The old link stopped working.'} Your events are still here.`">
        <template #icon><Unlink /></template>
        <button type="button" class="btn btn-main max-sm:w-full" @click="emit('open', calendar.id)">Add new link</button>
      </NoticeBar>
      <NoticeBar v-for="{ persona, calendars } in lost" :key="persona.id" :title="`${persona.name} is ${calendars.length > 0 ? 'no longer' : 'not'} connected`" :text="waiting(calendars)">
        <template #icon><House /></template>
        <a :href="connectAddress(persona.id)" class="btn btn-main max-sm:w-full"><span class="truncate">Connect {{ persona.name }}</span></a>
      </NoticeBar>
    </div>

    <h1 class="mx-1 mt-2 mb-5">{{ phone ? 'Coming up' : 'Your coming days' }}</h1>
    <!-- A calendar that was just added is seen in the days it fills. -->
    <ComingDays :key="added ?? ''" :calendars="following" :now="now" :first="added ? 7 : 4" />

    <section v-for="({ persona, calendars }, index) in groups" :key="persona.id">
      <h2 class="mx-1 mt-7 mb-3 flex items-center gap-2.5 text-[21px] tracking-[-.015em] sm:mt-[34px] sm:mb-3.5">
        <PersonaMark :name="persona.name" /><span class="min-w-0">{{ persona.name }}</span><span v-if="!persona.connected" class="font-text text-[15px] font-medium tracking-normal whitespace-nowrap text-muted">Not connected</span>
      </h2>
      <div class="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 sm:gap-[18px] lg:grid-cols-3">
        <CalendarCard v-for="calendar in calendars" :key="calendar.id" :calendar="calendar" :persona="persona.name" :now="now" :added="calendar.id === added" @open="emit('open', calendar.id)" @resume="emit('resume', calendar.id)" />
        <button v-if="canAdd && index === groups.length - 1" type="button" class="grid min-h-[120px] place-items-center rounded-[26px] border-[2.5px] border-dashed border-[#b5cbdd] p-[18px] text-center font-[650] sm:min-h-[206px]" @click="emit('add')">
          <span><span class="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-ink text-white"><Plus /></span>Add a calendar</span>
        </button>
      </div>
    </section>
    <a :href="connectAddress()" class="mx-1 mt-[26px] inline-flex items-center gap-2 font-[650] text-go"><Plus />Connect another persona</a>
  </main>
</template>
