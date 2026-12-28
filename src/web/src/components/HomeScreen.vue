<script setup lang="ts">
import { ArrowUpRight, CalendarPlus, Check, House, Plus, Unlink } from '@lucide/vue'
import { computed } from 'vue'
import type { Home, Persona } from '../../../shared/api.ts'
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
  .filter(({ persona }) => persona.connected))
const canAdd = computed(() => !props.added && props.home.personas.some(({ connected }) => connected))
const broken = computed(() => props.home.calendars.filter(({ state }) => state === 'needs_link'))
// A persona that never was connected is only missed right after trying that, or when there is no other to add a calendar to.
const lost = computed(() => props.home.personas.filter(({ id, connected, waiting }) => !connected && (waiting || id === props.missed || !props.home.personas.some(one => one.connected))))
const isNew = computed(() => props.home.calendars.find(({ id }) => id === props.added))
/** Its events are still coming in. */
const filling = computed(() => isNew.value?.busy && isNew.value.updated === undefined)
const following = computed(() => props.home.calendars.filter(({ state }) => state !== 'paused'))

function nameOf(id: string): string {
  return props.home.personas.find(persona => persona.id === id)?.name ?? ''
}

/** Hypersona shows the switch off to who took the access back before, and without it nothing can be updated. */
const SWITCH = 'In Hypersona, switch on “Works while you’re away”.'

function lostWords({ waiting }: Persona): string {
  return `${waiting ? 'Its calendars wait until you connect it again.' : 'Its calendars can’t be updated yet.'} ${SWITCH}`
}
</script>

<template>
  <main class="mx-auto w-full max-w-[1200px] px-4 pt-3 pb-7 sm:px-10 sm:pt-[22px] sm:pb-10">
    <div v-if="isNew" class="mb-5 flex flex-wrap items-center gap-3.5 rounded-[22px] bg-ink py-[13px] pr-3.5 pl-[18px] text-white" role="status">
      <span class="grid size-[34px] flex-none place-items-center rounded-[11px] bg-(--c) text-ink" :class="isNew.colour"><CalendarPlus v-if="filling" /><Check v-else /></span>
      <div v-if="filling" class="min-w-0 flex-1 basis-[200px]"><b class="font-bold">We’re adding {{ isNew.name }} to {{ nameOf(isNew.persona) }}</b><div class="text-sm opacity-80">You don’t have to wait here. It also goes on when you close this page.</div></div>
      <div v-else class="min-w-0 flex-1 basis-[200px]"><b class="font-bold">{{ isNew.name }} is in your {{ nameOf(isNew.persona) }} persona</b><div class="text-sm opacity-80">From now on it updates every hour, also while you’re away.</div></div>
      <a v-if="!filling" :href="CHRONICLE" class="btn h-[42px] bg-white/16 max-sm:w-full">See it in Chronicle <ArrowUpRight /></a>
    </div>
    <div v-if="broken.length || lost.length" class="mb-6 grid grid-cols-[minmax(0,1fr)] gap-3">
      <NoticeBar v-for="calendar in broken" :key="calendar.id" :title="`${calendar.name} needs a new link`" :text="`${calendar.updated ? `The old link stopped working on ${dateWords(calendar.updated)}.` : 'The old link stopped working.'} Your events are still here.`">
        <template #icon><Unlink /></template>
        <button type="button" class="btn btn-main max-sm:w-full" @click="emit('open', calendar.id)">Add new link</button>
      </NoticeBar>
      <NoticeBar v-for="persona in lost" :key="persona.id" :title="`${persona.name} is ${persona.waiting ? 'no longer' : 'not'} connected`" :text="lostWords(persona)">
        <template #icon><House /></template>
        <a :href="connectAddress(persona.id)" class="btn btn-main max-sm:w-full"><span class="truncate">Connect {{ persona.name }}</span></a>
      </NoticeBar>
    </div>

    <h1 class="mx-1 mt-2 mb-5">{{ phone ? 'Coming up' : 'Your coming days' }}</h1>
    <!-- A calendar that was just added is seen in the days it fills. -->
    <ComingDays :key="added ?? ''" :calendars="following" :now="now" :first="added ? 7 : 4" />

    <section v-for="({ persona, calendars }, index) in groups" :key="persona.id">
      <h2 class="mx-1 mt-7 mb-3 flex items-center gap-2.5 text-[21px] tracking-[-.015em] sm:mt-[34px] sm:mb-3.5">
        <PersonaMark :name="persona.name" /><span class="min-w-0">{{ persona.name }}</span>
      </h2>
      <div class="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 sm:gap-[18px] lg:grid-cols-3">
        <CalendarCard v-for="calendar in calendars" :key="calendar.id" :calendar="calendar" :now="now" :added="calendar.id === added" @open="emit('open', calendar.id)" @resume="emit('resume', calendar.id)" />
        <button v-if="canAdd && index === groups.length - 1" type="button" class="grid min-h-[120px] place-items-center rounded-[26px] border-[2.5px] border-dashed border-[#b5cbdd] p-[18px] text-center font-[650] sm:min-h-[206px]" @click="emit('add')">
          <span><span class="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-ink text-white"><Plus /></span>Add a calendar</span>
        </button>
      </div>
    </section>
    <a :href="connectAddress()" class="mx-1 mt-[26px] inline-flex items-center gap-2 font-[650] text-go"><Plus />Connect another persona</a>
  </main>
</template>
