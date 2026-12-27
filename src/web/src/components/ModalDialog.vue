<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, useTemplateRef } from 'vue'

defineProps<{ title: string, wide?: boolean, bare?: boolean, closable?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = useTemplateRef('dialog')

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <!-- The browser keeps the focus inside, and closes it with Escape. -->
  <dialog
    ref="dialog"
    :aria-label="title"
    class="mx-0 mt-auto mb-0 max-h-[94dvh] w-full max-w-full overflow-y-auto rounded-t-[30px] bg-white text-ink shadow-[0_30px_90px_rgb(12_35_64/.35)] backdrop:bg-[rgb(12_35_64/.42)] sm:m-auto sm:max-w-[calc(100%-2rem)] sm:rounded-[32px]"
    :class="[wide ? 'sm:w-[920px]' : 'sm:w-[640px]', bare ? '' : 'px-5 pt-7 pb-6 sm:px-9 sm:py-[34px]']"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
  >
    <button v-if="closable" type="button" class="absolute top-5 right-4 grid size-10 place-items-center rounded-full bg-soft sm:top-6 sm:right-6" aria-label="Close" @click="emit('close')">
      <X />
    </button>
    <slot />
  </dialog>
</template>
