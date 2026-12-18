<template>
  <!-- Only pictures: the text of the Round says what happened -->
  <div class="moment" aria-hidden="true">
    <template v-for="{ name, face } in moments" :key="name">
      <div v-if="name === 'die-tumble'" :data-moment="name" class="die">
        <DieFace :face="face" alt="" />
      </div>
      <img v-else :data-moment="name" :class="name === 'counter-drop' ? 'counter' : 'cup'" :src="IMAGES[name]" alt="">
    </template>
  </div>
</template>

<script>
import CUP from '../assets/table/cup.svg'
import COUNTER from '../assets/table/counter.svg'
import DieFace from './DieFace.vue'

const IMAGES = { 'cup-slam': CUP, 'cup-lift': CUP, 'counter-drop': COUNTER }

// One or more physical moments, over the middle of the screen: the cup slams down, a die
// tumbles, the cup lifts and a Counter drops into the Pot. They let every click through,
// and say `done` once played. Their sounds in `sound.js` keep time with them.
export default {
  name: 'TableMoment',
  components: { DieFace },
  props: {
    // From `momentsBetween`.
    moments: { type: Array, required: true }
  },
  emits: ['done'],
  created () {
    this.IMAGES = IMAGES
  },
  mounted () {
    // At the latest after the longest moment, also if a browser cannot tell when its
    // animations end or cancels one, as when the device changes its reduced motion setting.
    this.timer = setTimeout(() => this.$emit('done'), 3000)
    if (!this.$el.getAnimations) return
    Promise.all(this.$el.getAnimations({ subtree: true }).map(({ finished }) => finished))
      .then(() => this.$emit('done'), () => {})
  },
  unmounted () {
    clearTimeout(this.timer)
  }
}
</script>

<style scoped>
.moment {
  position: fixed;
  z-index: 1;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
}

.moment > * {
  grid-area: 1 / 1;
  opacity: 0;
  filter: drop-shadow(0 0.6rem 0.5rem rgb(0 0 0 / 60%));
  animation-fill-mode: both;
}

.cup {
  width: 7rem;
}

.die {
  width: 3.5rem;
}

.counter {
  width: 3rem;
}

/* The dice rattle in the cup, held above the table, and it slams down at 0.6 s */
[data-moment='cup-slam'] {
  animation: cup-slam 1.1s linear;
}

@keyframes cup-slam {
  0% { opacity: 0; transform: translateY(-3rem); }
  8% { opacity: 1; transform: translateY(-3rem); }
  16% { transform: translate(-0.3rem, -3rem) rotate(-9deg); }
  26% { transform: translate(0.3rem, -3.1rem) rotate(8deg); }
  36% { transform: translate(-0.25rem, -3rem) rotate(-7deg); }
  46% { transform: translate(0.2rem, -3.1rem) rotate(6deg); }
  52% { transform: translateY(-3.3rem); animation-timing-function: ease-in; }
  55% { transform: translateY(0) scale(1.05, 0.93); }
  62% { transform: translateY(0) scale(1); }
  85% { opacity: 1; }
  100% { opacity: 0; transform: translateY(0); }
}

/* The die lands, rolls on and comes to rest, knocking the wood at 0.35, 0.65 and 0.8 s */
[data-moment='die-tumble'] {
  animation: die-tumble 1s linear;
}

@keyframes die-tumble {
  0% { opacity: 0; transform: translate(-7rem, -4rem) rotate(-600deg); animation-timing-function: ease-in; }
  10% { opacity: 1; }
  35% { transform: translate(-3.5rem, 0) rotate(-300deg); animation-timing-function: ease-out; }
  50% { transform: translate(-1.5rem, -1rem) rotate(-120deg); animation-timing-function: ease-in; }
  65% { transform: translate(0, 0) rotate(-20deg); animation-timing-function: ease-out; }
  72% { transform: translate(0.3rem, -0.3rem) rotate(-5deg); animation-timing-function: ease-in; }
  80% { transform: translate(0.4rem, 0) rotate(0); }
  88% { opacity: 1; }
  100% { opacity: 0; transform: translate(0.4rem, 0); }
}

/* The cup rests over the revealed dice, then lifts slowly away */
[data-moment='cup-lift'] {
  animation: cup-lift 2s linear;
}

@keyframes cup-lift {
  0% { opacity: 0; transform: translateY(0); }
  8% { opacity: 1; transform: translateY(0); }
  22% { transform: translateY(0); animation-timing-function: ease-in-out; }
  60% { opacity: 1; }
  100% { opacity: 0; transform: translateY(-8rem); }
}

/* Once the cup is up, a Counter drops into the Pot below it and bounces once */
[data-moment='counter-drop'] {
  margin-top: 9rem;
  animation: counter-drop 0.6s 0.85s linear;
}

@keyframes counter-drop {
  0% { opacity: 0; transform: translateY(-6rem); animation-timing-function: ease-in; }
  10% { opacity: 1; }
  55% { transform: translateY(0) scale(1.08, 0.9); animation-timing-function: ease-out; }
  62% { transform: translateY(0) scale(1); }
  70% { transform: translateY(-0.5rem); animation-timing-function: ease-in; }
  80% { transform: translateY(0); }
  88% { opacity: 1; }
  100% { opacity: 0; transform: translateY(0); }
}

/* Without movement for a device that asks for less: each only shows and fades */
@media (prefers-reduced-motion: reduce) {
  .moment > * {
    animation-name: moment-fade;
  }
}

@keyframes moment-fade {
  0% { opacity: 0; }
  20% { opacity: 1; }
  75% { opacity: 1; }
  100% { opacity: 0; }
}
</style>
