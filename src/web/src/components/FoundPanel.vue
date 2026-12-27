<script setup lang="ts">
import { Check, ChevronDown, Folder as FolderIcon, FolderPlus } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { COLOURS, type Colour, type Folder, type Found, type NewCalendar, type Persona } from '../../../shared/api.ts'
import { api, isOver } from '../lib/api.ts'
import { dateTile, daysWords, howMany } from '../lib/days.ts'
import { SOURCE_NAMES } from '../lib/sources.ts'
import { usePhone } from '../lib/screen.ts'
import PersonaMark from './PersonaMark.vue'
import SourceMark from './SourceMark.vue'

const props = defineProps<{ found: Found, link: string, personas: Persona[], taken: Colour[], now: Date }>()
const emit = defineEmits<{ back: [], added: [id: string], failed: [error: unknown] }>()

const phone = usePhone()
const name = computed(() => props.found.name ?? props.found.site)
const persona = ref(props.personas[0]!.id)
const colour = ref<Colour>(COLOURS.find(one => !props.taken.includes(one)) ?? 'blue')
const folders = ref<Folder[]>([])
/** The id of a folder, or nothing for a new one. */
const folder = ref('')
const choosing = ref(false)
const busy = ref(false)
const failed = ref(false)

const shown = computed(() => props.found.next.slice(0, phone.value ? 2 : 3))
const personaName = computed(() => props.personas.find(({ id }) => id === persona.value)!.name)
const folderName = computed(() => folders.value.find(({ id }) => id === folder.value)?.name ?? name.value)

watch(persona, async (id) => {
  folders.value = []
  folder.value = ''
  // Without the list a new folder can still be made.
  const found = await api.folders(id).catch(() => [])
  if (id !== persona.value) return
  folders.value = found
  folder.value = found.find(one => one.name.toLowerCase() === name.value.toLowerCase())?.id ?? ''
}, { immediate: true })

/** A press closes the list. The arrow keys go through it, which the browser tells as clicks on the radio button itself. */
function choose(id: string, { target }: Event): void {
  if (target instanceof HTMLInputElement) return
  folder.value = id
  choosing.value = false
}

async function add(): Promise<void> {
  busy.value = true
  failed.value = false
  const calendar: Omit<NewCalendar, 'timeZone'> = { link: props.link, name: name.value, persona: persona.value, colour: colour.value, folder: folder.value === '' ? { name: name.value } : { id: folder.value } }
  try {
    emit('added', (await api.add(calendar)).id)
  }
  catch (error) {
    if (isOver(error)) emit('failed', error)
    failed.value = true
    busy.value = false
  }
}
</script>

<template>
  <div class="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,10fr)_minmax(0,13fr)]">
    <section class="tinted px-5 pt-[26px] pb-[22px] sm:px-8 sm:py-[34px]" :class="colour">
      <div class="flex items-center gap-3 font-[650]"><SourceMark :source="found.source" /><span class="min-w-0 truncate">{{ found.source === 'web' ? found.site : `${SOURCE_NAMES[found.source]} calendar` }}</span></div>
      <h2 class="mt-3.5 mb-[5px] text-[31px] sm:mt-[18px] sm:text-[35px]">{{ name }}</h2>
      <p class="mb-[18px] font-[550]">{{ howMany(found, now) }}</p>
      <div v-for="(event, index) in shown" :key="index" class="mt-[9px] flex items-center gap-[15px] rounded-[17px] bg-white px-[15px] py-[11px] text-ink">
        <div class="w-[42px] flex-none text-center text-[13px] leading-[1.1] font-semibold text-(--d)"><b class="number block text-[25px] leading-none">{{ dateTile(event).day }}</b>{{ dateTile(event).month }}</div>
        <div class="min-w-0"><b class="block truncate font-bold">{{ event.title }}</b><div class="text-sm text-muted">{{ daysWords(event) }}</div></div>
      </div>
      <p v-if="found.events > shown.length" class="mt-4 text-sm font-[650]">and {{ (found.events - shown.length).toLocaleString('en-GB') }} more</p>
    </section>

    <form class="px-5 pt-1 pb-6 sm:px-9 sm:py-[34px]" @submit.prevent="add">
      <h2 class="text-2xl max-sm:sr-only">Is this the one?</h2>
      <p class="mt-1 text-muted max-sm:sr-only">Choose where it goes.</p>

      <fieldset class="min-w-0">
        <legend class="label">Persona</legend>
        <div class="grid grid-cols-2 gap-2.5">
          <label v-for="one in personas" :key="one.id" class="choice relative min-w-0">
            <input v-model="persona" type="radio" name="persona" :value="one.id" class="sr-only">
            <PersonaMark :name="one.name" /><span class="min-w-0 flex-1 truncate">{{ one.name }}</span><Check v-if="persona === one.id" />
          </label>
        </div>
      </fieldset>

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

      <fieldset v-else class="min-w-0">
        <legend class="label">Colour</legend>
        <div class="flex gap-3">
          <label v-for="one in COLOURS" :key="one" class="relative size-[30px] rounded-full bg-(--c) has-checked:shadow-[0_0_0_3px_#fff,0_0_0_5.5px_var(--color-ink)] has-focus-visible:outline-3 has-focus-visible:outline-offset-6 has-focus-visible:outline-[#2f6bff]" :class="one">
            <input v-model="colour" type="radio" name="colour" :value="one" :aria-label="one === 'sun' ? 'yellow' : one" class="sr-only">
          </label>
        </div>
      </fieldset>

      <p v-if="failed" class="mt-5 font-[550] text-bad" role="alert">That did not work. Try again in a moment.</p>
      <div class="mt-7 flex justify-end gap-3">
        <button type="button" class="btn btn-quiet" @click="emit('back')">Back</button>
        <button type="submit" class="btn btn-main min-w-0 max-sm:flex-1" :disabled="busy"><span class="truncate">{{ busy ? 'Adding…' : `Add to ${personaName}` }}</span></button>
      </div>
    </form>
  </div>
</template>
