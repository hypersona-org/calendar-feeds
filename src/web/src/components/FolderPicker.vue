<script setup lang="ts">
import { Check, ChevronDown, Folder as FolderIcon, FolderPlus } from '@lucide/vue'
import { computed } from 'vue'
import type { Folder } from '../../../shared/api.ts'

/** `name` is what a new folder would be called. */
const props = defineProps<{ folders: Folder[], name: string }>()
/** The id of a folder, or nothing for a new one. */
const folder = defineModel<string>({ required: true })
const choosing = defineModel<boolean>('choosing', { required: true })

const folderName = computed(() => props.folders.find(({ id }) => id === folder.value)?.name ?? props.name)

/** A press closes the list. The arrow keys go through it, which the browser tells as clicks on the radio button itself. */
function choose(id: string, { target }: Event): void {
  if (target instanceof HTMLInputElement) return
  folder.value = id
  choosing.value = false
}
</script>

<template>
  <div class="label">Folder</div>
  <button type="button" class="flex h-[52px] w-full items-center gap-[11px] rounded-[17px] bg-white px-[15px] font-[550]" :class="choosing ? 'shadow-[inset_0_0_0_2.5px_var(--color-ink)]' : 'shadow-[inset_0_0_0_1.5px_var(--color-line)]'" :aria-expanded="choosing" @click="choosing = !choosing">
    <FolderIcon /><span class="min-w-0 truncate">{{ folderName }}</span><span v-if="folder === ''" class="flex-none font-medium text-muted">new folder</span><span class="flex-1" /><ChevronDown />
  </button>
  <fieldset v-if="choosing" class="mt-[7px] max-h-[230px] min-w-0 overflow-y-auto rounded-[20px] bg-white p-[7px] shadow-[0_0_0_1px_var(--color-line),0_20px_50px_rgb(12_35_64/.18)]">
    <legend class="sr-only">Folder</legend>
    <label v-for="one in [...folders, { id: '', name: `New folder “${name}”` }]" :key="one.id" class="relative flex items-center gap-3 rounded-[13px] px-3 py-2.5 has-checked:bg-soft has-checked:font-[650] has-focus-visible:outline-3 has-focus-visible:outline-[#2f6bff]" :class="one.id === '' ? 'font-[650]' : ''" @click="choose(one.id, $event)">
      <input v-model="folder" type="radio" name="folder" :value="one.id" class="sr-only" @keydown.enter.prevent="choosing = false">
      <FolderPlus v-if="one.id === ''" /><FolderIcon v-else /><span class="min-w-0 flex-1 truncate">{{ one.name }}</span><Check v-if="folder === one.id" />
    </label>
  </fieldset>
</template>
