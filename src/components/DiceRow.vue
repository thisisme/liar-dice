<template>
  <div class="dice" :role="label ? 'group' : null" :aria-label="label">
    <img v-for="(face, die) in dice" :key="die" :src="IMAGES[face]" :alt="FACE_NAMES[face]">
  </div>
</template>

<script>
import nine from '../assets/dices/nine.svg'
import ten from '../assets/dices/ten.svg'
import jack from '../assets/dices/jack.svg'
import queen from '../assets/dices/queen.svg'
import king from '../assets/dices/king.svg'
import ace from '../assets/dices/ace.svg'
import { FACE_NAMES } from '../hand-names.js'

const IMAGES = { 1: nine, 2: ten, 3: jack, 4: queen, 5: king, 6: ace }

export default {
  name: 'DiceRow',
  props: {
    dice: { type: Array, required: true },
    // Names the row for screen readers, where the text around it does not.
    label: { type: String, default: null }
  },
  created () {
    this.IMAGES = IMAGES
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

.dice img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
}
</style>
