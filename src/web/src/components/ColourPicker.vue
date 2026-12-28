<script setup lang="ts">
import { COLOURS, type Colour } from '../../../shared/api.ts'

const colour = defineModel<Colour>({ required: true })
</script>

<template>
  <fieldset class="min-w-0">
    <legend class="label">Colour</legend>
    <div class="flex gap-3">
      <label v-for="one in COLOURS" :key="one" class="relative size-[30px] rounded-full bg-(--c) has-checked:shadow-[0_0_0_3px_#fff,0_0_0_5.5px_var(--color-ink)] has-focus-visible:outline-3 has-focus-visible:outline-offset-6 has-focus-visible:outline-[#2f6bff]" :class="one">
        <input v-model="colour" type="radio" name="colour" :value="one" :aria-label="one === 'sun' ? 'yellow' : one" class="sr-only">
      </label>
    </div>
  </fieldset>
</template>
