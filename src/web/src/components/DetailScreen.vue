<script setup lang="ts">
import { ArrowLeft, ArrowUpRight, LockKeyhole, Pencil, RefreshCw } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import type { Calendar, CalendarDetails, LinkProblem, Persona } from '../../../shared/api.ts'
import { api, isOver } from '../lib/api.ts'
import { busyWords, dateTile, isComing, lastUpdatedWords, many, momentWords, timeWords, updatedWords } from '../lib/days.ts'
import { askWhile } from '../lib/screen.ts'
import { PAGE_INSTEAD, pageInstead, placeOf, problemWords, updateWords } from '../lib/sources.ts'
import ChangeDialog from './ChangeDialog.vue'
import NoticeBar from './NoticeBar.vue'
import PasteField from './PasteField.vue'
import PersonaMark from './PersonaMark.vue'
import RemoveDialog from './RemoveDialog.vue'
import SourceMark from './SourceMark.vue'
import SwitchButton from './SwitchButton.vue'

const props = defineProps<{ id: string, known?: Calendar | undefined, personas: Persona[], now: Date }>()
/** `changed` asks for the overview to be read again. */
const emit = defineEmits<{ back: [], changed: [], removed: [], failed: [error: unknown] }>()

const details = ref<CalendarDetails>()
/** What the person switched the updates to, until that is done. */
const wanted = ref<boolean>()
const updating = ref(false)
const removing = ref(false)
const changing = ref(false)
const replacing = ref(false)
const link = ref('')
const looking = ref(false)
const problem = ref<LinkProblem>()
/** The last thing the person asked for did not work. */
const failed = ref(false)

/** What the overview knows shows at once. The rest follows. */
const calendar = computed((): Calendar & Partial<CalendarDetails> | undefined => {
  const one = details.value ?? props.known
  return one && wanted.value !== undefined && one.state !== 'needs_link' ? { ...one, ...(wanted.value ? { state: 'following', busy: true } : { state: 'paused' }) } : one
})
const persona = computed(() => props.personas.find(({ id }) => id === calendar.value?.persona)?.name ?? '')
const broken = computed(() => calendar.value?.state === 'needs_link')
const place = computed(() => calendar.value ? placeOf(calendar.value.source, calendar.value.site) : '')
const status = computed(() => {
  if (!calendar.value) return ''
  const { state, events, updated } = calendar.value
  if (broken.value) return lastUpdatedWords(updated)
  const when = state === 'paused' ? 'Paused' : calendar.value.busy ? busyWords(calendar.value) : updatedWords(updated, props.now)
  return events === undefined || !updated ? when : `${many(events, 'event')}, ${when.charAt(0).toLowerCase()}${when.slice(1)}`
})
/** Whether the website said itself that the calendar is not there any more. */
const gone = computed(() => {
  const [latest] = details.value?.updates ?? []
  return latest !== undefined && 'problem' in latest && latest.problem === 'gone'
})
const next = computed(() => {
  const { coming = [], next: later } = calendar.value ?? {}
  return (coming.length > 0 ? coming : later ? [later] : []).filter(event => isComing(event, props.now)).slice(0, 4)
})
const wrong = computed((): readonly [string, string] | undefined => {
  const page = pageInstead(link.value)
  if (page) return PAGE_INSTEAD[page]
  return problem.value ? problemWords(problem.value, link.value) : undefined
})
const following = computed({
  get: () => calendar.value?.state !== 'paused',
  set: async (on) => {
    wanted.value = on
    await change(() => api.follow(props.id, on))
    if (wanted.value === on) wanted.value = undefined
  },
})

watch(() => props.id, load, { immediate: true })
watch(link, () => { problem.value = undefined })

// When this goes wrong what is there stays as it is.
askWhile(() => details.value?.busy === true, async () => {
  const now = await api.details(props.id).catch(() => undefined)
  if (!now) return
  details.value = now
  if (!now.busy) emit('changed')
})

async function load(): Promise<void> {
  try {
    details.value = await api.details(props.id)
  }
  catch (error) {
    emit('failed', error)
  }
}

async function change(work: () => Promise<unknown>): Promise<void> {
  failed.value = false
  try {
    await work()
  }
  catch (error) {
    if (isOver(error)) return emit('failed', error)
    failed.value = true
    return
  }
  await load()
  emit('changed')
}

async function wasChanged(): Promise<void> {
  changing.value = false
  await load()
  emit('changed')
}

async function updateNow(): Promise<void> {
  updating.value = true
  await change(() => api.updateNow(props.id))
  updating.value = false
}

async function replace(text: string): Promise<void> {
  if (looking.value || pageInstead(text)) return
  looking.value = true
  await change(async () => {
    problem.value = (await api.replaceLink(props.id, text)).problem
    if (problem.value) return
    link.value = ''
    replacing.value = false
  })
  looking.value = false
}
</script>

<template>
  <main class="mx-auto w-full max-w-[1200px] px-4 pt-3 pb-7 sm:px-10 sm:pt-[22px] sm:pb-10">
    <a href="/" class="mx-1 mb-[18px] inline-flex items-center gap-[7px] font-[650]" @click.prevent="emit('back')"><ArrowLeft />Your calendars</a>
    <template v-if="calendar">
      <div class="tinted flex flex-col gap-6 rounded-[28px] px-5 py-[22px] sm:flex-row sm:items-end sm:rounded-[32px] sm:px-9 sm:py-8" :class="calendar.state === 'paused' ? 'grey' : calendar.colour">
        <div class="min-w-0 flex-1">
          <SourceMark :source="calendar.source" />
          <h1 class="mt-[18px]">{{ calendar.name }}</h1>
          <div class="mt-[7px] font-[550]">{{ status }}</div>
        </div>
        <div class="flex flex-wrap gap-3">
          <button type="button" class="btn bg-white" :disabled="!details" @click="changing = true"><Pencil />Change</button>
          <button v-if="calendar.state === 'following'" type="button" class="btn bg-white" :disabled="updating || calendar.busy" @click="updateNow"><RefreshCw :class="updating || calendar.busy ? 'motion-safe:animate-spin' : ''" />{{ updating || calendar.busy ? 'Updating…' : 'Update now' }}</button>
        </div>
      </div>

      <p v-if="failed" class="mx-1 mt-4 font-[550] text-bad" role="alert">That did not work. Try again in a moment.</p>

      <section v-if="broken || replacing" class="card mt-[22px] px-[18px] py-[22px] sm:px-8 sm:py-7">
        <h2>{{ broken ? 'This link stopped working' : 'Paste the new link' }}</h2>
        <p class="mt-[7px] mb-[18px] text-muted"><template v-if="broken">{{ gone ? `${place} says the calendar is gone. Copy the new link there` : `Copy the new link at ${place}` }} and paste it here. </template>Your events stay as they are.</p>
        <PasteField v-model="link" :busy="looking" :wrong="wrong !== undefined" :focus="replacing" @done="replace" />
        <NoticeBar v-if="wrong" :title="wrong[0]" :text="wrong[1]" class="mt-3.5" />
        <a v-if="broken && calendar.source === 'web'" :href="`https://${calendar.site}`" target="_blank" rel="noopener noreferrer" class="mt-4 inline-flex items-center gap-[7px] font-[650] wrap-anywhere text-go">Open {{ calendar.site }} <ArrowUpRight /></a>
      </section>

      <div class="mt-4 grid items-start gap-4 sm:mt-[22px] grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] sm:gap-[22px]">
        <section class="card px-[18px] pt-5 pb-3.5 sm:px-[26px]">
          <h3 class="mb-1.5">Next</h3>
          <div v-for="(event, index) in next" :key="index" class="flex gap-[18px] py-3" :class="index > 0 ? 'border-t border-line' : ''">
            <div class="w-[52px] text-sm font-semibold text-muted">{{ dateTile(event).weekday }}<div class="number text-[28px] text-ink">{{ dateTile(event).day }}</div></div>
            <div class="grid min-w-0 flex-1 content-center"><div class="event" :class="calendar.colour"><time v-if="!event.allDay">{{ timeWords(event) }}</time>{{ event.title }}</div></div>
          </div>
          <p v-if="next.length === 0" class="pb-3 text-muted">{{ calendar.busy && !calendar.updated ? busyWords(calendar) : calendar.unread ? 'We can’t show the events right now.' : 'Nothing planned.' }}</p>
        </section>

        <div class="grid grid-cols-[minmax(0,1fr)] gap-4 sm:gap-[22px]">
          <section class="card divide-y divide-line [&>div]:flex [&>div]:items-center [&>div]:gap-3.5 [&>div]:px-[18px] [&>div]:py-[15px] sm:[&>div]:px-[22px] sm:[&>div]:py-[17px]">
            <div>
              <div class="min-w-0 flex-1"><b class="font-bold">Keep up to date</b><div class="text-sm text-muted">Every hour, also while you’re away</div></div>
              <SwitchButton v-model="following" label="Keep up to date" />
            </div>
            <div>
              <PersonaMark :name="persona" />
              <div class="min-w-0 flex-1"><b class="font-bold">{{ persona }}</b><div class="truncate text-sm text-muted">{{ calendar.folder === undefined ? '\u00a0' : `In the folder ${calendar.folder.name}` }}</div></div>
              <a v-if="calendar.open" :href="calendar.open" class="font-[650] text-go">Open</a>
            </div>
            <div v-if="!broken">
              <LockKeyhole class="text-muted" />
              <div class="min-w-0 flex-1"><b class="font-bold">Link</b><div class="truncate text-sm text-muted">From {{ place }}, kept hidden</div></div>
              <button type="button" class="font-[650] text-go" @click="replacing = !replacing">{{ replacing ? 'Cancel' : 'Replace' }}</button>
            </div>
          </section>
          <section class="card px-[22px] py-5">
            <h3 class="mb-3">Updates</h3>
            <div v-for="update in calendar.updates?.slice(0, 3)" :key="update.at" class="flex gap-3 py-1.5"><span class="flex-1 text-muted">{{ momentWords(update.at, now) }}</span><span class="text-right font-[650]">{{ updateWords(update) }}</span></div>
            <p v-if="calendar.updates?.length === 0" class="text-muted">None yet.</p>
          </section>
        </div>
      </div>

      <div class="mx-1 my-6 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <span class="flex-1 text-sm text-muted">To change an event, change it {{ calendar.source === 'web' ? `at ${place}` : `in ${place}` }}. It follows here within the hour.</span>
        <button type="button" class="font-bold text-bad" @click="removing = true">Remove this calendar</button>
      </div>
      <ChangeDialog v-if="changing && details" :calendar="details" :persona="persona" @close="changing = false" @changed="wasChanged" @failed="emit('failed', $event)" />
      <RemoveDialog v-if="removing && details" :calendar="details" :persona="persona" @close="removing = false" @removed="emit('removed')" @failed="emit('failed', $event)" />
    </template>
  </main>
</template>
