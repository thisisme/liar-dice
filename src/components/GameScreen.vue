<template>
  <main>
    <h1 ref="heading" tabindex="-1">{{ over ? 'Game over' : 'Game in progress' }}</h1>
    <RoundPanel />
    <!-- After the Round, so that its controls come first by keyboard -->
    <p class="mute">
      <label><input v-model="muted" type="checkbox"> Mute sounds</label>
    </p>
    <ScoreBoard v-if="over" />

    <h2 id="play-order-heading" ref="playOrder" tabindex="-1">Play order</h2>
    <ol aria-labelledby="play-order-heading" class="players seats">
      <!-- By place: a removed player's name can be that of a player seated after them -->
      <li v-for="{ player, place } in seats" :key="place" :class="{ turn: place === game.turn }">
        {{ player.name }}{{ place === you ? ' (you)' : '' }}
        <strong v-if="player.host" class="mark">Host</strong>
        <strong v-if="player.counters === 0" class="mark">Out</strong>
        <strong v-if="place === game.turn" class="mark">Current turn</strong>
        <strong v-if="player.disconnected" class="mark">Disconnected</strong>
        <strong v-if="player.removed" class="mark">{{ player.dropped ? 'Dropped' : 'Removed' }}</strong>
        <div class="counters">
          <CounterStack v-if="player.counters" :count="player.counters" />
          {{ player.counters }} {{ player.counters === 1 ? 'counter' : 'counters' }}
        </div>
        <RemovePlayer :player="player" @focus-lost="$refs.playOrder?.focus()" />
      </li>
    </ol>
    <p class="form-error" role="alert">{{ removeError }}</p>
    <p v-if="observers.length" class="watching">
      <strong>Watching:</strong> {{ watchingText }}
    </p>
    <!-- Only the Host gets these -->
    <RemovePlayer
      v-for="observer in observers"
      :key="observer.name"
      :player="observer"
      watching
      @focus-lost="$refs.playOrder?.focus()"
    />
    <p v-if="nextGame.length" class="watching">
      <strong>Next game:</strong> {{ nextGameText }}
    </p>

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
import RemovePlayer from './RemovePlayer.vue'
import RoundPanel from './RoundPanel.vue'
import ScoreBoard from './ScoreBoard.vue'
import { isMuted, setMuted } from '../sound.js'

export default {
  name: 'GameScreen',
  components: { CounterStack, DiceRow, RemovePlayer, RoundPanel, ScoreBoard },
  data () {
    return {
      muted: isMuted()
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
    // The players of this Game in play order, with their places. Those who joined once it was
    // over come after them. A newcomer can take the place of a removed player, last in order.
    seats () {
      const order = this.game.order ?? this.players.flatMap((player, place) => player.nextGame ? [] : [place])
      return order.map(place => ({ player: this.players[place], place }))
    },
    nextGame () {
      return this.players.flatMap((player, place) => player.nextGame ? [{ ...player, place }] : [])
    },
    nextGameText () {
      return this.nextGame.map(({ name, host, disconnected, place }) =>
        name + (place === this.you ? ' (you)' : '') + (host ? ' (Host)' : '') + (disconnected ? ' (disconnected)' : '')
      ).join(', ')
    },
    you () {
      return this.$store.state.session.you
    },
    // Those who joined the Game while it runs, in the order they came, until they are
    // seated.
    observers () {
      return this.$store.state.session.session.observers ?? []
    },
    watchingText () {
      const place = this.$store.state.session.watching?.place
      return this.observers.map(({ name, disconnected }, index) =>
        name + (index === place ? ' (you)' : '') + (disconnected ? ' (disconnected)' : '')
      ).join(', ')
    },
    removeError () {
      return this.$store.state.session.removeError?.message
    }
  },
  watch: {
    muted (muted) {
      setMuted(muted)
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

.watching {
  margin: 0.5rem 0 0;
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
