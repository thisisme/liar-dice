<template>
  <section>
    <div class="dice" :class="`dice-${dice}`" @click="click()">
      <img :src="getDiceImage(dice)" alt="">
    </div>
  </section>
</template>

<script>
import nine from '@/assets/dices/nine.svg'
import ten from '@/assets/dices/ten.svg'
import jack from '@/assets/dices/jack.svg'
import queen from '@/assets/dices/queen.svg'
import king from '@/assets/dices/king.svg'
import ace from '@/assets/dices/ace.svg'

// Die value 1-6 maps to nine through ace
const faces = { 1: nine, 2: ten, 3: jack, 4: queen, 5: king, 6: ace }

export default {
  name: 'TheDice',
  props: {
    dice: {
      type: Number,
      required: true
    }
  },
  emits: ['throwdice'],
  methods: {
    getDiceImage (dice) {
      return faces[dice]
    },
    click () {
      this.$emit('throwdice')
    }
  }
}
</script>

<style lang="scss" scoped>
  .dice {
    width: 10rem;
    img {
      width: 100%;
    }
  }
</style>
