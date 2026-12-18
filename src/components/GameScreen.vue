<template>
  <main>
    <h1 ref="heading" tabindex="-1">{{ over ? 'Game over' : 'Game in progress' }}</h1>
    <RoundPanel />
    <!-- After the Round, so that its controls come first by keyboard -->
    <p class="mute">
      <label><input v-model="muted" type="checkbox"> Mute sounds</label>
    </p>
    <TableMoment
      v-for="{ moments, id } in playing"
      :key="id"
      :moments="moments"
      @done="playing = playing.filter(other => other.id !== id)"
    />
    <ScoreBoard v-if="over" />

    <h2 id="play-order-heading">Play order</h2>
    <ol aria-labelledby="play-order-heading" class="players seats">
      <li v-for="(player, index) in players" :key="player.name" :class="{ turn: index === game.turn }">
        {{ player.name }}{{ index === you ? ' (you)' : '' }}
        <strong v-if="player.host" class="mark">Host</strong>
        <strong v-if="player.counters === 0" class="mark">Out</strong>
        <strong v-if="index === game.turn" class="mark">Current turn</strong>
        <strong v-if="player.disconnected" class="mark">Disconnected</strong>
        <div class="counters">
          <CounterStack v-if="player.counters" :count="player.counters" />
          {{ player.counters }} {{ player.counters === 1 ? 'counter' : 'counters' }}
        </div>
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
import CounterStack from './CounterStack.vue'
import DiceRow from './DiceRow.vue'
import RoundPanel from './RoundPanel.vue'
import ScoreBoard from './ScoreBoard.vue'
import TableMoment from './TableMoment.vue'
import { isMuted, playSound, setMuted } from '../sound.js'
import { momentsBetween } from '../table-moments.js'

export default {
  name: 'GameScreen',
  components: { CounterStack, DiceRow, RoundPanel, ScoreBoard, TableMoment },
  data () {
    return {
      muted: isMuted(),
      // The moments that are playing, as { moments, id }, each until it is done: the next
      // throw can come before a Challenge has shown its Counter drop.
      playing: [],
      played: 0
    }
  },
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
  watch: {
    muted (muted) {
      setMuted(muted)
    },
    game (game, before) {
      // There is no Game once the Host plays again.
      const moments = game && before ? momentsBetween(before, game) : []
      if (!moments.length) return
      this.played++
      this.playing = [...this.playing, { moments, id: this.played }]
      for (const { name } of moments) playSound(name)
    }
  },
  mounted () {
    this.$refs.heading.focus()
  }
}
</script>

<style scoped>
.mute {
  margin: 1rem 0 0;
}

.mute label {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  cursor: pointer;
}

.mute input {
  width: 1.5rem;
  height: 1.5rem;
  margin: 0;
  accent-color: var(--brass);
  /* Light boxes stand out on the dark wood, as the dice checkboxes do on leather */
  color-scheme: light;
}

/* The player whose Turn it is sits under the lamp. The text says so too. */
.seats li {
  padding-inline-start: 0.5rem;
  border-inline-start: 4px solid transparent;
}

.seats .turn {
  border-inline-start-color: var(--brass);
  background: rgb(214 173 85 / 14%);
}

.counters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  font-size: 1rem;
}

.hands {
  padding-inline-start: 1.5rem;
}

.hands li + li {
  margin-top: 0.75rem;
}
</style>
