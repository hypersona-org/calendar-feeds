<script setup lang="ts">
import { ArrowRight, Link, X } from '@lucide/vue'
import { computed, nextTick, onMounted, useTemplateRef } from 'vue'
import { pageInstead } from '../lib/sources.ts'
import SourceMark from './SourceMark.vue'

const link = defineModel<string>({ required: true })
const props = defineProps<{ busy?: boolean, wrong?: boolean, focus?: boolean }>()
/** The person is done with the link: it was pasted, or they pressed Enter. */
const emit = defineEmits<{ done: [link: string] }>()

const input = useTemplateRef('input')
const source = computed(() => pageInstead(link.value))
const canPaste = typeof navigator.clipboard?.readText === 'function'

onMounted(async () => {
  if (!props.focus) return
  // A dialog around this field opens after it is mounted, and moves the focus to its first button.
  await nextTick()
  input.value?.focus()
})

function done(text: string): void {
  link.value = text.trim()
  if (link.value !== '') emit('done', link.value)
}

function pasted(event: ClipboardEvent): void {
  const text = event.clipboardData?.getData('text') ?? ''
  if (text.trim() === '') return
  event.preventDefault()
  done(text)
}

async function paste(): Promise<void> {
  try {
    done(await navigator.clipboard.readText())
  }
  catch {
    // The person did not allow it: they can still paste into the field.
    input.value?.focus()
  }
}

function clear(): void {
  link.value = ''
  input.value?.focus()
}
</script>

<template>
  <form class="flex h-[62px] items-center gap-[13px] rounded-[20px] border-[2.5px] bg-white pr-[9px] pl-4 text-base sm:h-[66px] sm:pl-5 sm:text-lg" :class="wrong ? 'border-[#d97706]' : 'border-ink'" @submit.prevent="done(link)">
    <SourceMark v-if="source" :source="source" />
    <Link v-else aria-hidden="true" />
    <!-- Not type="url": webcal:// and an address without https:// are fine too. -->
    <input ref="input" v-model="link" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="The calendar’s link" placeholder="Paste the calendar’s link" class="min-w-0 flex-1 truncate outline-none placeholder:text-muted" :readonly="busy" @paste="pasted">
    <span v-if="busy" class="pr-3 text-sm font-[650] text-muted" role="status">Looking…</span>
    <template v-else-if="link">
      <button v-if="!wrong" type="submit" class="grid size-[46px] place-items-center rounded-full bg-ink text-white" aria-label="Look at this calendar"><ArrowRight /></button>
      <button type="button" class="grid size-10 flex-none place-items-center rounded-full bg-soft" aria-label="Clear the link" @click="clear"><X /></button>
    </template>
    <button v-else-if="canPaste" type="button" class="btn btn-main sm:hidden" @click="paste">Paste</button>
  </form>
</template>
