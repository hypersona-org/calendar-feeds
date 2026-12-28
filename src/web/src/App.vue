<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import type { Home, Source } from '../../shared/api.ts'
import AddDialog from './components/AddDialog.vue'
import AppFoot from './components/AppFoot.vue'
import AppHeader from './components/AppHeader.vue'
import DetailScreen from './components/DetailScreen.vue'
import EmptyScreen from './components/EmptyScreen.vue'
import HomeScreen from './components/HomeScreen.vue'
import LandingScreen from './components/LandingScreen.vue'
import LoadingScreen from './components/LoadingScreen.vue'
import NoticeBar from './components/NoticeBar.vue'
import { api, NotFound, SignedOut } from './lib/api.ts'
import { SOURCES } from './lib/sources.ts'
import { askWhile, useNow } from './lib/screen.ts'

const NOT_CONNECTED = new Map([
  ['failed', { title: 'That did not work', text: 'Try again in a moment.' }],
  ['not_open', { title: 'Calendar Feeds isn’t open yet', text: 'You will be able to connect your Hypersona here soon.' }],
])

const now = useNow()
const state = ref<'loading' | 'signed_out' | 'failed' | 'ready'>('loading')
const home = shallowRef<Home>()
const path = ref(location.pathname)
const adding = ref<{ link?: string, source?: Source }>()
const added = ref<string>()
/** What came of connecting, when it did not go well: a name in `NOT_CONNECTED`, or the id of a persona that the app may not update. */
const outcome = new URLSearchParams(location.search).get('connect') ?? undefined
const notConnected = ref(NOT_CONNECTED.get(outcome ?? ''))
const missed = ref(outcome)

/** The calendar whose own page is open. */
const open = computed(() => /^\/calendars\/([^/]+)$/u.exec(path.value)?.[1])
const connected = computed(() => home.value?.personas.filter(persona => persona.connected) ?? [])

/** Counts what was asked for the overview, so that an answer which comes late does not take the place of a newer one. */
let asked = 0
let shown = 0

async function read(): Promise<void> {
  const mine = ++asked
  const answer = await api.home()
  if (mine < shown) return
  shown = mine
  home.value = answer
}

async function load(): Promise<void> {
  try {
    await read()
    state.value = 'ready'
  }
  catch (error) {
    state.value = error instanceof SignedOut ? 'signed_out' : 'failed'
  }
}

// Someone may be looking at what is there, so when this goes wrong it stays as it is.
askWhile(
  () => state.value === 'ready' && !open.value && home.value!.calendars.some(({ busy }) => busy),
  () => read().catch((error: unknown) => { if (error instanceof SignedOut) state.value = 'signed_out' }),
)

function failed(error: unknown): void {
  adding.value = undefined
  // A calendar that was removed on another device, or an old bookmark.
  if (error instanceof NotFound) void wasRemoved()
  else state.value = error instanceof SignedOut ? 'signed_out' : 'failed'
}

function go(to: string): void {
  if (to !== path.value) history.pushState(null, '', to)
  path.value = to
  added.value = undefined
  notConnected.value = undefined
  missed.value = undefined
  scrollTo(0, 0)
}

async function wasAdded(id: string): Promise<void> {
  adding.value = undefined
  await load()
  go('/')
  added.value = id
}

async function wasRemoved(): Promise<void> {
  await load()
  go('/')
}

async function resume(id: string): Promise<void> {
  // It shows at once. What was asked before this says nothing about it.
  shown = ++asked
  home.value = { ...home.value!, calendars: home.value!.calendars.map(one => one.id === id ? { ...one, state: 'following', busy: true } : one) }
  try {
    await api.follow(id, true)
    await load()
  }
  catch (error) {
    failed(error)
  }
}

async function signOut(): Promise<void> {
  try {
    await api.signOut()
    go('/')
    state.value = 'signed_out'
  }
  catch (error) {
    failed(error)
  }
}

function moved(): void {
  path.value = location.pathname
}

onMounted(async () => {
  addEventListener('popstate', moved)
  if (outcome) history.replaceState(null, '', location.pathname)
  await load()
  // The address that a phone sent to a computer, to follow the steps there.
  const source = SOURCES.find(one => one === new URLSearchParams(location.search).get('add'))
  if (source && connected.value.length > 0) adding.value = { source }
})
onScopeDispose(() => removeEventListener('popstate', moved))
</script>

<template>
  <div v-if="state === 'signed_out'">
    <AppHeader :signed-in="false" />
    <NoticeBar v-if="notConnected" v-bind="notConnected" class="mx-4 sm:mx-10" />
    <LandingScreen :now="now" />
    <AppFoot />
  </div>
  <div v-else class="flex min-h-screen flex-col">
    <AppHeader :signed-in="state === 'ready'" :can-add="state === 'ready' && !open && connected.length > 0 && home!.calendars.length > 0" @add="adding = {}" @home="go('/')" @sign-out="signOut" />
    <NoticeBar v-if="notConnected" v-bind="notConnected" class="mx-4 sm:mx-10" />
    <div v-if="state === 'failed'" class="mx-auto my-24 max-w-md px-5 text-center" role="alert">
      <h1>We can’t reach your calendars</h1>
      <p class="mt-3 mb-6 text-lg text-muted">Your events are safe in your Hypersona. Try again in a moment.</p>
      <button type="button" class="btn btn-main" @click="load">Try again</button>
    </div>
    <template v-else-if="home">
      <DetailScreen v-if="open" :id="open" :key="open" :known="home.calendars.find(({ id }) => id === open)" :personas="home.personas" :now="now" @back="go('/')" @changed="load" @removed="wasRemoved" @failed="failed" />
      <EmptyScreen v-else-if="home.calendars.length === 0 && connected.length > 0 && !home.personas.some(({ id }) => id === missed)" :now="now" @add="adding = $event" />
      <HomeScreen v-else :home="home" :now="now" :added="added" :missed="missed" @add="adding = {}" @open="go(`/calendars/${$event}`)" @resume="resume" />
    </template>
    <LoadingScreen v-else-if="!open" :now="now" />
    <span v-else class="sr-only" role="status">Loading</span>
    <span class="flex-1" />
    <AppFoot />
    <AddDialog v-if="adding" :personas="connected" :taken="home!.calendars.map(({ colour }) => colour)" :now="now" :start="adding" @close="adding = undefined" @added="wasAdded" @failed="failed" />
  </div>
</template>
