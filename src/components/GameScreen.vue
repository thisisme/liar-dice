<template>
  <main>
    <h1 ref="heading" tabindex="-1">Game in progress</h1>
    <p><strong>{{ players[game.turn].name }}</strong> starts.</p>

    <h2 id="play-order-heading">Play order</h2>
    <ol aria-labelledby="play-order-heading" class="players">
      <li v-for="(player, index) in players" :key="player.name">
        {{ player.name }}{{ index === you ? ' (you)' : '' }}
        <strong v-if="player.host">Host</strong>
        <div>{{ player.counters }} {{ player.counters === 1 ? 'counter' : 'counters' }}</div>
        <strong v-if="index === game.turn">Current turn</strong>
      </li>
    </ol>

    <section aria-labelledby="roll-off-heading">
      <h2 id="roll-off-heading">Opening roll-off</h2>
      <template v-for="(roll, index) in game.rollOff" :key="index">
        <h3>Roll {{ index + 1 }}</h3>
        <p v-if="index > 0">The players tied for the highest hand roll again.</p>
        <ul class="hands">
          <li v-for="result in roll" :key="result.player">
            <strong>{{ players[result.player].name }}</strong>
            <div class="dice">
              <img v-for="(face, die) in result.dice" :key="die" :src="faces[face].image" :alt="faces[face].name">
            </div>
            <div>{{ result.hand }}</div>
          </li>
        </ul>
      </template>
    </section>
  </main>
</template>

<script>
import nine from '../assets/dices/nine.svg'
import ten from '../assets/dices/ten.svg'
import jack from '../assets/dices/jack.svg'
import queen from '../assets/dices/queen.svg'
import king from '../assets/dices/king.svg'
import ace from '../assets/dices/ace.svg'

const faces = {
  1: { image: nine, name: 'Nine' },
  2: { image: ten, name: 'Ten' },
  3: { image: jack, name: 'Jack' },
  4: { image: queen, name: 'Queen' },
  5: { image: king, name: 'King' },
  6: { image: ace, name: 'Ace' }
}

export default {
  name: 'GameScreen',
  data () {
    return { faces }
  },
  computed: {
    game () {
      return this.$store.state.session.session.game
    },
    players () {
      return this.$store.state.session.session.players
    },
    you () {
      return this.$store.state.session.you
    }
  },
  mounted () {
    this.$refs.heading.focus()
  }
}
</script>

<style scoped>
li + li {
  margin-top: 0.75rem;
}

.hands {
  padding-inline-start: 1.5rem;
}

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
