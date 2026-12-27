<script setup lang="ts">
import { ArrowUpRight, Check, Info, Share } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { Source } from '../../../shared/api.ts'
import { HELP } from '../lib/help.ts'
import { usePhone } from '../lib/screen.ts'
import HelpPicture from './HelpPicture.vue'

const props = defineProps<{ source: Source }>()
const help = computed(() => HELP[props.source])
const phone = usePhone()
const copied = ref(false)

/** Sends the address of these steps, to open them on a computer. */
async function send(): Promise<void> {
  const url = `${location.origin}/?add=${props.source}`
  try {
    if ('share' in navigator) await navigator.share({ title: 'Add a calendar to Calendar Feeds', url })
    else {
      await (navigator as Navigator).clipboard.writeText(url)
      copied.value = true
    }
  }
  catch {
    // The person closed the share sheet.
  }
}
</script>

<template>
  <ol class="mt-4 grid gap-3 sm:mt-[22px] sm:gap-[18px]" :class="help.steps.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'">
    <HelpPicture v-for="(step, index) in help.steps" :key="step.text" :step="step" :number="index + 1" />
  </ol>
  <div class="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
    <p class="flex flex-1 items-start gap-2.5 text-sm text-muted [&_svg]:mt-px"><Info aria-hidden="true" />{{ help.tip }}</p>
    <template v-if="help.open">
      <button v-if="phone && help.computerOnly" type="button" class="btn btn-main" @click="send"><Check v-if="copied" /><Share v-else />{{ copied ? 'Link copied' : 'Send this to my computer' }}</button>
      <a v-else :href="help.open.address" target="_blank" rel="noopener noreferrer" class="btn btn-main">{{ help.open.name }}<ArrowUpRight /></a>
    </template>
  </div>
</template>
