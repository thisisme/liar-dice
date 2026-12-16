<template>
  <div class="dice" :role="label ? 'group' : null" :aria-label="label">
    <DieFace v-for="(face, die) in dice" :key="die" :face="face" :alt="FACE_NAMES[face]" />
  </div>
</template>

<script>
import { FACE_NAMES } from '../hand-names.js'
import DieFace from './DieFace.vue'

export default {
  name: 'DiceRow',
  components: { DieFace },
  props: {
    dice: { type: Array, required: true },
    // Names the row for screen readers, where the text around it does not.
    label: { type: String, default: null }
  },
  created () {
    this.FACE_NAMES = FACE_NAMES
  }
}
</script>

<style scoped>
.dice {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.25rem;
  max-width: 13rem;
  margin-block: 0.25rem;
}
</style>
