<script setup lang="ts">
import { Hand } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import type { Colour, Found, LinkProblem, Persona, Source } from '../../../shared/api.ts'
import { api, isOver } from '../lib/api.ts'
import { OURS, PAGE_INSTEAD, pageInstead, problemWords } from '../lib/sources.ts'
import FoundPanel from './FoundPanel.vue'
import LinkHelp from './LinkHelp.vue'
import ModalDialog from './ModalDialog.vue'
import NoticeBar from './NoticeBar.vue'
import PasteField from './PasteField.vue'
import SourcePicker from './SourcePicker.vue'

const props = defineProps<{ personas: Persona[], taken: Colour[], now: Date, start: { link?: string, source?: Source } }>()
const emit = defineEmits<{ close: [], added: [id: string], failed: [error: unknown] }>()

const link = ref(props.start.link ?? '')
const source = ref(props.start.source)
const busy = ref(false)
const problem = ref<LinkProblem | 'ours'>()
/** The link the problem is about: it goes away when the person changes the link. */
const looked = ref('')
const found = ref<Found>()

const instead = computed(() => pageInstead(link.value))
const wrong = computed((): readonly [string, string] | undefined => {
  if (instead.value) return PAGE_INSTEAD[instead.value]
  return problem.value && looked.value === link.value ? problem.value === 'ours' ? OURS : problemWords(problem.value, link.value) : undefined
})
/** Someone who copied the wrong thing sees where the right link is. */
const help = computed(() => instead.value ?? source.value)

async function look(text: string): Promise<void> {
  if (busy.value || pageInstead(text)) return
  busy.value = true
  problem.value = undefined
  looked.value = text
  try {
    const answer = await api.look(text)
    if ('found' in answer) found.value = answer.found
    else problem.value = answer.problem
  }
  catch (error) {
    if (isOver(error)) emit('failed', error)
    problem.value = 'ours'
  }
  busy.value = false
}

onMounted(() => {
  if (link.value !== '') void look(link.value)
})
</script>

<template>
  <ModalDialog :title="found ? 'Is this the one?' : 'Add a calendar'" :wide="found !== undefined || help !== undefined" :bare="found !== undefined" :closable="!found" @close="emit('close')">
    <FoundPanel v-if="found" :found="found" :link="link" :personas="personas" :taken="taken" :now="now" @back="found = undefined" @added="emit('added', $event)" @failed="emit('failed', $event)" />
    <template v-else>
      <h2>Add a calendar</h2>
      <p class="mt-1.5 mr-[50px] mb-5 text-muted">Paste its link and we do the rest.</p>
      <PasteField v-model="link" :busy="busy" :wrong="wrong !== undefined" focus @done="look" />
      <NoticeBar v-if="wrong" :title="wrong[0]" :text="wrong[1]" class="mt-3.5"><template #icon><Hand /></template></NoticeBar>
      <template v-if="!instead">
        <div class="label sm:pt-[26px]">Where is your calendar now?</div>
        <SourcePicker :picked="source" @pick="source = $event" />
      </template>
      <LinkHelp v-if="help" :source="help" />
    </template>
  </ModalDialog>
</template>
