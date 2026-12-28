<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef } from 'vue'
import type { CalendarChange, CalendarDetails, Folder } from '../../../shared/api.ts'
import { api, isOver } from '../lib/api.ts'
import { many } from '../lib/days.ts'
import ColourPicker from './ColourPicker.vue'
import FolderPicker from './FolderPicker.vue'
import ModalDialog from './ModalDialog.vue'
import SourceMark from './SourceMark.vue'

const props = defineProps<{ calendar: CalendarDetails, persona: string }>()
const emit = defineEmits<{ close: [], changed: [], failed: [error: unknown] }>()

const input = useTemplateRef('input')
const { name: oldName, colour: oldColour, folder: oldFolder } = props.calendar
const name = ref(oldName)
const colour = ref(oldColour)
const folders = ref<Folder[]>([oldFolder])
/** The id of a folder, or nothing for a new one. */
const folder = ref(oldFolder.id)
const choosing = ref(false)
const busy = ref(false)
const failed = ref(false)

/** Without a name the calendar keeps the one it has. */
const newName = computed(() => name.value.trim() || oldName)
const folderName = computed(() => folders.value.find(({ id }) => id === folder.value)?.name ?? newName.value)
const change = computed((): CalendarChange => ({
  ...(newName.value === oldName ? {} : { name: newName.value }),
  ...(colour.value === oldColour ? {} : { colour: colour.value }),
  ...(folder.value === oldFolder.id ? {} : { folder: folder.value === '' ? { name: newName.value } : { id: folder.value } }),
}))

onMounted(async () => {
  // The dialog opens after this is mounted, and moves the focus to its first button.
  await nextTick()
  input.value?.focus()
  // Without the list a new folder can still be made.
  const found = await api.folders(props.calendar.persona).catch(() => [])
  folders.value = found.some(({ id }) => id === oldFolder.id) ? found : [oldFolder, ...found]
})

async function save(): Promise<void> {
  if (Object.keys(change.value).length === 0) return emit('close')
  busy.value = true
  failed.value = false
  try {
    await api.change(props.calendar.id, change.value)
    emit('changed')
  }
  catch (error) {
    if (isOver(error)) emit('failed', error)
    failed.value = true
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :title="`Change ${oldName}`" bare @close="emit('close')">
    <div class="tinted flex items-center gap-3.5 px-5 py-[22px] sm:px-[34px] sm:py-[26px]" :class="colour">
      <SourceMark :source="calendar.source" />
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-[28px] sm:text-[31px]">{{ newName }}</h2>
        <div class="font-[550]">{{ many(calendar.events, 'event') }} in {{ persona }}</div>
      </div>
    </div>
    <form class="px-5 pt-1 pb-6 sm:px-[34px] sm:pt-2 sm:pb-[30px]" @submit.prevent="save">
      <label class="label block" for="calendar-name">Name</label>
      <input id="calendar-name" ref="input" v-model="name" type="text" maxlength="200" autocomplete="off" class="h-[52px] w-full rounded-[17px] bg-white px-[15px] font-[550] shadow-[inset_0_0_0_1.5px_var(--color-line)] outline-none focus:shadow-[inset_0_0_0_2.5px_var(--color-ink)]">
      <ColourPicker v-model="colour" />
      <FolderPicker v-model="folder" v-model:choosing="choosing" :folders="folders" :name="newName" />
      <p v-if="folder !== oldFolder.id && calendar.events > 0" class="mt-2.5 text-sm wrap-anywhere text-muted">{{ calendar.events === 1 ? 'The event moves' : `The ${many(calendar.events, 'event')} move` }} along to {{ folderName }}.</p>
      <p v-if="failed" class="mt-5 font-[550] text-bad" role="alert">That did not work. Try again in a moment.</p>
      <div class="mt-7 flex justify-end gap-3">
        <button type="button" class="btn btn-quiet" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn btn-main max-sm:flex-1" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </ModalDialog>
</template>
