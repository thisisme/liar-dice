<template>
  <fieldset aria-describedby="reroll-help">
    <legend>Your dice</legend>
    <p id="reroll-help">
      Choose dice to throw again, each at most once this turn. An open roll throws one die and shows
      it to everyone. A hidden roll throws one or more at once, and only you see them.
    </p>
    <div class="dice tray">
      <label v-for="(face, place) in dice" :key="place" class="die" :class="{ chosen: chosen.includes(place) }">
        <DieFace :face="face" alt="" />
        <input v-model="chosen" type="checkbox" :value="place" :disabled="thrown.includes(place)">
        <span class="visually-hidden">Die {{ place + 1 }}: {{ FACE_NAMES[face] }}</span>
        <span v-if="faceUp.includes(place)">Face up</span>
        <span v-if="thrown.includes(place)">Thrown</span>
      </label>
    </div>
    <p class="form-error" role="alert">{{ problem }}</p>
    <div class="choices">
      <button type="button" @click="openRoll">Open roll</button>
      <button type="button" @click="hiddenRoll">Hidden roll</button>
    </div>
  </fieldset>
</template>

<script>
import { FACE_NAMES } from '../hand-names.js'
import DieFace from './DieFace.vue'

// The dice of the player who Accepted, to choose which to Reroll and how. Dice are
// named by their place, from 0.
export default {
  name: 'RerollForm',
  components: { DieFace },
  props: {
    dice: { type: Array, required: true },
    faceUp: { type: Array, default: () => [] },
    // Dice that were thrown this Turn, and so cannot be thrown again.
    thrown: { type: Array, default: () => [] }
  },
  emits: ['reroll'],
  data () {
    return { chosen: [], problem: '' }
  },
  watch: {
    chosen () {
      this.problem = ''
    },
    thrown (thrown) {
      this.chosen = this.chosen.filter(place => !thrown.includes(place))
    }
  },
  created () {
    this.FACE_NAMES = FACE_NAMES
  },
  methods: {
    openRoll () {
      if (this.chosen.length !== 1) return this.explain('Choose one die for an open roll.')
      this.$emit('reroll', { type: 'open-roll', die: this.chosen[0] })
    },
    hiddenRoll () {
      if (!this.chosen.length) return this.explain('Choose at least one die for a hidden roll.')
      this.$emit('reroll', { type: 'hidden-roll', dice: [...this.chosen].sort() })
    },
    // Emptied first, as only changes are read out.
    async explain (problem) {
      this.problem = ''
      await this.$nextTick()
      this.problem = problem
    }
  }
}
</script>

<style scoped>
fieldset {
  min-width: 0;
  margin: 1rem 0;
  padding: 0;
  border: none;
}

legend {
  padding: 0;
  font-weight: 600;
}

p {
  margin: 0.25rem 0 0.5rem;
}

.dice {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.25rem;
  max-width: 24rem;
  padding: 0.75rem 0.5rem;
}

.die {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.125rem;
  border: 2px solid transparent;
  border-radius: 0.375rem;
  font-size: 0.875rem;
  line-height: 1.2;
  text-align: center;
  cursor: pointer;
}

/* A chosen die is picked up from the tray. The ticked box says so too. */
.die.chosen {
  border-color: var(--brass);
  background: rgb(214 173 85 / 16%);
}

.die:has(input:disabled) {
  cursor: default;
}

.die input {
  width: 1.5rem;
  height: 1.5rem;
  margin: 0;
  accent-color: var(--brass);
  /* Light boxes stand out on the dark leather */
  color-scheme: light;
}
</style>
