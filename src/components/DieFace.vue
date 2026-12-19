<template>
  <img :src="IMAGES[face]">
</template>

<script>
import nine from '../assets/table/nine.svg'
import ten from '../assets/table/ten.svg'
import jack from '../assets/table/jack.svg'
import queen from '../assets/table/queen.svg'
import king from '../assets/table/king.svg'
import ace from '../assets/table/ace.svg'

const IMAGES = { 1: nine, 2: ten, 3: jack, 4: queen, 5: king, 6: ace }

// The picture of one die. Whoever uses it sets `alt`.
export default {
  name: 'DieFace',
  props: {
    face: { type: Number, required: true }
  },
  created () {
    this.IMAGES = IMAGES
  }
}
</script>

<style scoped>
img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
}
</style>
