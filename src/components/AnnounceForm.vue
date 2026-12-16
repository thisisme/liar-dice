<template>
  <form @submit.prevent="$emit('announce', choice)">
    <div class="field">
      <label for="announce-hand">Hand</label>
      <select id="announce-hand" v-model="hand">
        <option v-for="option in hands" :key="option" :value="option">{{ option }}</option>
      </select>
    </div>
    <div v-for="(label, position) in faceLabels" :key="position" class="field">
      <label :for="`announce-face-${position}`">{{ label }}</label>
      <select
        :id="`announce-face-${position}`"
        :value="choice.faces[position]"
        @change="chooseFace(position, Number($event.target.value))"
      >
        <option v-for="face in facesOffered(position)" :key="face" :value="face">{{ FACE_NAMES[face] }}</option>
      </select>
    </div>
    <button type="submit">Announce</button>
  </form>
</template>

<script>
import { higherAnnouncements } from '../../shared/hands.mjs'
import { FACE_NAMES } from '../hand-names.js'

const FACE_LABELS = {
  'Two pair': ['Higher pair', 'Lower pair'],
  'Full house': ['Three of a kind', 'Pair'],
  'Low straight': [],
  'High straight': []
}

// Offers only Announcements that rank higher than the previous one, whatever the
// dice show. The choice is always one of them, the lowest to begin with.
export default {
  name: 'AnnounceForm',
  props: {
    previous: { type: Object, default: null }
  },
  emits: ['announce'],
  data () {
    return { choice: higherAnnouncements(this.previous)[0] }
  },
  computed: {
    offered () {
      return higherAnnouncements(this.previous)
    },
    hands () {
      return [...new Set(this.offered.map(({ hand }) => hand))]
    },
    hand: {
      get () {
        return this.choice.hand
      },
      set (hand) {
        this.choice = this.offered.find(announcement => announcement.hand === hand)
      }
    },
    faceLabels () {
      return FACE_LABELS[this.choice.hand] ?? ['Face']
    }
  },
  created () {
    this.FACE_NAMES = FACE_NAMES
  },
  methods: {
    // Announcements of the chosen Hand that share the faces chosen before this one.
    matching (position) {
      const { hand, faces } = this.choice
      return this.offered.filter(announcement => announcement.hand === hand &&
        announcement.faces.slice(0, position).every((face, index) => face === faces[index]))
    },
    facesOffered (position) {
      return [...new Set(this.matching(position).map(({ faces }) => faces[position]))]
    },
    // Keeps the face chosen after this one if it is still allowed.
    chooseFace (position, face) {
      const allowed = this.matching(position).filter(({ faces }) => faces[position] === face)
      this.choice = allowed.find(({ faces }) => faces[position + 1] === this.choice.faces[position + 1]) ?? allowed[0]
    }
  }
}
</script>
