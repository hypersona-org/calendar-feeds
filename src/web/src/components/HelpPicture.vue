<script setup lang="ts">
import { ChevronDown, Copy, Info, Link, CalendarDays, CalendarPlus } from '@lucide/vue'

/** One step of finding a link: a small drawing of the window, with the thing to press marked. */
export interface Step {
  /** The heading in the drawing. */
  title?: string
  /** The words right above what to press. */
  label?: string
  /** What to press, as it is written there. */
  press: string
  icon?: 'calendar' | 'link' | 'subscribe'
  after?: 'copy' | 'info' | 'open' | 'switch'
  /** Grey lines above and below, as a share of the width. */
  lines: [number[], number[]]
  /** A button drawn under the marked line. */
  button?: string
  /** What the person does. A part between stars is bold. */
  text: string
}

defineProps<{ step: Step, number: number }>()

const ICONS = { calendar: CalendarDays, link: Link, subscribe: CalendarPlus }
const AFTER = { copy: Copy, info: Info, open: ChevronDown }
</script>

<template>
  <li class="grid grid-cols-[158px_1fr] items-center gap-3.5 sm:block">
    <div class="h-28 overflow-hidden rounded-2xl bg-sky px-2.5 pt-3 sm:h-[178px] sm:rounded-[20px] sm:px-[18px] sm:pt-5" aria-hidden="true">
      <div class="h-[170px] rounded-t-[13px] bg-white p-2 text-[11px] shadow-[0_8px_24px_rgb(12_35_64/.13)] sm:p-3 sm:text-[13px]">
        <div v-if="step.title" class="px-1 pb-1 font-[650] max-sm:tracking-tight max-sm:whitespace-nowrap">{{ step.title }}</div>
        <div v-for="width in step.lines[0]" :key="width" class="mx-[3px] my-[7px] h-[7px] rounded-[5px] bg-[#e4ecf3] sm:mx-1 sm:my-[11px] sm:h-[9px]" :style="{ width: `${width}%` }" />
        <div v-if="step.label" class="px-1 py-[3px] font-[650] whitespace-nowrap max-sm:text-[9.5px]">{{ step.label }}</div>
        <div class="relative my-1 flex items-center gap-[5px] rounded-[9px] bg-white px-[7px] py-[5px] font-[650] whitespace-nowrap shadow-[0_0_0_2.5px_#2f6bff] sm:gap-2 sm:px-2.5 sm:py-[7px] [&>svg]:size-3 sm:[&>svg]:size-[15px]">
          <component :is="ICONS[step.icon]" v-if="step.icon" />
          <span class="min-w-0 flex-1 overflow-hidden">{{ step.press }}</span>
          <span v-if="step.after === 'switch'" class="h-[15px] w-[26px] rounded-[9px] bg-[#12a876]" />
          <component :is="AFTER[step.after]" v-else-if="step.after" />
          <span class="absolute right-[22px] -bottom-[11px] z-2 drop-shadow-[0_2px_3px_rgb(12_35_64/.35)] sm:right-[26px] sm:-bottom-3.5">
            <svg class="size-[19px]! sm:size-6!" viewBox="0 0 24 24"><path d="M5 2l14 11h-7l4 8-3 1.500-4-8-4 5z" fill="#0c2340" stroke="#fff" stroke-width="1.500" /></svg>
          </span>
        </div>
        <div v-for="width in step.lines[1]" :key="width" class="mx-[3px] my-[7px] h-[7px] rounded-[5px] bg-[#e4ecf3] sm:mx-1 sm:my-[11px] sm:h-[9px]" :style="{ width: `${width}%` }" />
        <span v-if="step.button" class="mx-1 my-0.5 inline-block rounded-[7px] bg-[#2f6bff] px-3 py-[5px] font-[650] text-white">{{ step.button }}</span>
      </div>
    </div>
    <div class="flex flex-col gap-1.5 text-[14.5px] leading-[1.38] sm:mt-3 sm:flex-row sm:gap-2.5 sm:text-[15px]">
      <span class="number grid size-[25px] flex-none place-items-center rounded-full bg-ink text-sm tracking-normal text-white" aria-hidden="true">{{ number }}</span>
      <span><template v-for="(part, index) in step.text.split('*')" :key="index"><b v-if="index % 2" class="font-bold">{{ part }}</b><template v-else>{{ part }}</template></template></span>
    </div>
  </li>
</template>
