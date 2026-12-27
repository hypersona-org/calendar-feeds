<script setup lang="ts">
import { ref } from 'vue'
import type { CalendarDetails } from '../../../shared/api.ts'
import { api, isOver } from '../lib/api.ts'
import { many } from '../lib/days.ts'
import ModalDialog from './ModalDialog.vue'
import SwitchButton from './SwitchButton.vue'

const props = defineProps<{ calendar: CalendarDetails, persona: string }>()
const emit = defineEmits<{ close: [], removed: [], failed: [error: unknown] }>()

const keep = ref(true)
const busy = ref(false)
const failed = ref(false)

async function remove(): Promise<void> {
  busy.value = true
  failed.value = false
  try {
    await api.remove(props.calendar.id, keep.value ? 'keep' : 'delete')
    emit('removed')
  }
  catch (error) {
    if (isOver(error)) emit('failed', error)
    failed.value = true
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :title="`Stop following ${calendar.name}?`" @close="emit('close')">
    <h2>Stop following {{ calendar.name }}?</h2>
    <p class="mt-2 mb-5 text-muted">Calendar Feeds deletes the link and stops updating.</p>
    <div class="tinted flex items-center gap-3 rounded-[20px] px-[19px] py-[17px]" :class="calendar.colour">
      <div class="min-w-0 flex-1">
        <b class="font-bold">Keep the {{ many(calendar.events, 'event') }}</b>
        <div class="text-sm">{{ keep ? `They stay in ${persona} as they are now.` : `They are deleted from ${persona}.` }}</div>
      </div>
      <SwitchButton v-model="keep" label="Keep the events" />
    </div>
    <p v-if="failed" class="mt-4 font-[550] text-bad" role="alert">That did not work. Try again in a moment.</p>
    <div class="mt-[26px] flex justify-end gap-3">
      <button type="button" class="btn btn-quiet max-sm:flex-1" @click="emit('close')">Cancel</button>
      <button type="button" class="btn btn-delete max-sm:flex-1" :disabled="busy" @click="remove">{{ busy ? 'Removing…' : 'Remove' }}</button>
    </div>
  </ModalDialog>
</template>
