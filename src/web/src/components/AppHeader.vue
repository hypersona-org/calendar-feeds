<script setup lang="ts">
import { CodeXml, Plus, User } from '@lucide/vue'
import { SOURCE_CODE } from '../lib/addresses.ts'

defineProps<{ signedIn: boolean, canAdd?: boolean }>()
const emit = defineEmits<{ add: [], home: [], signOut: [] }>()
</script>

<template>
  <header class="flex h-[66px] items-center px-[18px] sm:h-20 sm:px-10">
    <a href="/" class="flex items-center gap-3 font-head text-lg font-bold tracking-[-.02em] sm:text-xl" @click.prevent="emit('home')">
      <img src="/icon-192.png" alt="" class="size-[34px] sm:size-[38px]">Calendar Feeds
    </a>
    <span class="flex-1" />
    <a v-if="!signedIn" :href="SOURCE_CODE" class="flex items-center gap-2 font-[650]"><CodeXml /><span class="max-sm:sr-only">Source code</span></a>
    <button v-if="canAdd" type="button" class="btn btn-main max-sm:size-11 max-sm:p-0" @click="emit('add')">
      <Plus /><span class="max-sm:sr-only">Add a calendar</span>
    </button>
    <details v-if="signedIn" class="relative ml-3">
      <summary class="grid size-11 list-none place-items-center rounded-full bg-white" aria-label="Your account"><User /></summary>
      <div class="card absolute right-0 z-10 mt-2 grid w-56 p-2 font-[550]">
        <a href="https://app.hypersona.org" class="rounded-xl px-3 py-2.5 hover:bg-soft">Open Hypersona</a>
        <button type="button" class="rounded-xl px-3 py-2.5 hover:bg-soft" @click="emit('signOut')">Sign out</button>
      </div>
    </details>
  </header>
</template>
