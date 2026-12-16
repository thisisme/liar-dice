<template>
  <main>
    <h1 ref="heading" tabindex="-1">{{ over ? 'Game over' : 'Game in progress' }}</h1>
    <RoundPanel />
    <ScoreBoard v-if="over" />

    <h2 id="play-order-heading">Play order</h2>
    <ol aria-labelledby="play-order-heading" class="players">
      <li v-for="(player, index) in players" :key="player.name">
        {{ player.name }}{{ index === you ? ' (you)' : '' }}
        <strong v-if="player.host">Host</strong>
        <div>{{ player.counters }} {{ player.counters === 1 ? 'counter' : 'counters' }}</div>
        <strong v-if="player.counters === 0">Out</strong>
        <strong v-if="index === game.turn">Current turn</strong>
        <strong v-if="player.disconnected">Disconnected</strong>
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
            <DiceRow :dice="result.dice" />
            <div>{{ result.hand }}</div>
          </li>
        </ul>
      </template>
    </section>
  </main>
</template>

<script>
import DiceRow from './DiceRow.vue'
import RoundPanel from './RoundPanel.vue'
import ScoreBoard from './ScoreBoard.vue'

export default {
  name: 'GameScreen',
  components: { DiceRow, RoundPanel, ScoreBoard },
  computed: {
    game () {
      return this.$store.state.session.session.game
    },
    over () {
      return this.game.phase === 'over'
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
</style>
