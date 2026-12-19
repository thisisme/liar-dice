<template>
  <form @submit.prevent="$emit('announce', choice)">
    <div class="field">
      <label for="announce-hand">Hand</label>
      <select id="announce-hand" v-model="hand">
        <option v-for="option in hands" :key="option" :value="option">{{ option }}</option>
      </select>
    </div>
    <div v-for="(label, position) in labels" :key="position" class="field">
      <label :for="`announce-face-${position}`">{{ label }}</label>
      <select
        :id="`announce-face-${position}`"
        :value="named(choice)[position] ?? NONE"
        @change="choose(position, Number($event.target.value))"
      >
        <option v-for="face in facesOffered(position)" :key="face" :value="face">{{ FACE_NAMES[face] ?? 'None' }}</option>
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
const KICKER_LABELS = ['Leftover die', 'Second leftover die', 'Third leftover die', 'Fourth leftover die']

// The value of the "None" choice for a leftover die: no face.
const NONE = 0

// The faces an Announcement names, in the order they are chosen: the Hand's faces,
// then its leftover dice (Kickers), highest first.
const named = ({ faces, kickers }) => [...faces, ...kickers]

// Offers only Announcements that rank higher than the previous one, whatever the
// dice show. The choice is always one of them, the lowest to begin with. The leftover
// dice are chosen one at a time: the next one is offered once one is named.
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
    // A label for each choice on screen: the Hand's faces, the leftover dice named so far,
    // and one more leftover die if the Hand can have one.
    labels () {
      const { hand, faces, kickers } = this.choice
      const labels = [...(FACE_LABELS[hand] ?? ['Face']), ...KICKER_LABELS.slice(0, kickers.length + 1)]
      return labels.slice(0, faces.length + kickers.length + 1)
        .filter((_, position) => position < faces.length + kickers.length || this.facesOffered(position).some(face => face !== NONE))
    }
  },
  created () {
    this.FACE_NAMES = FACE_NAMES
    this.NONE = NONE
  },
  methods: {
    named,
    // Announcements of the chosen Hand that share the faces chosen before this one.
    matching (position) {
      const chosen = named(this.choice).slice(0, position)
      return this.offered.filter(announcement => announcement.hand === this.choice.hand &&
        chosen.every((face, index) => face === named(announcement)[index]))
    },
    // The faces offered at this position, lowest first, with NONE first for a leftover
    // die that can be left out.
    facesOffered (position) {
      return [...new Set(this.matching(position).map(announcement => named(announcement)[position] ?? NONE))]
    },
    // Keeps as many of the faces chosen after this one as are still allowed.
    choose (position, face) {
      const allowed = this.matching(position).filter(announcement => (named(announcement)[position] ?? NONE) === face)
      const later = named(this.choice).slice(position + 1)
      const kept = announcement => {
        const faces = named(announcement).slice(position + 1)
        const differs = later.findIndex((face, index) => face !== faces[index])
        return differs === -1 ? later.length : differs
      }
      this.choice = allowed.reduce((best, announcement) => kept(announcement) > kept(best) ? announcement : best)
    }
  }
}
</script>
