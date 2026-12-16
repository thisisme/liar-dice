<template>
  <section aria-labelledby="round-heading">
    <h2 id="round-heading" ref="heading" tabindex="-1">{{ heading }}</h2>
    <!-- Always present, so each change is read out to a player who did not cause it -->
    <p class="visually-hidden" role="status">{{ status }}</p>

    <div v-if="game.result">
      <p>{{ challengeText }}</p>
      <DiceRow :dice="game.result.dice" label="Revealed dice" />
      <p>{{ shownText }}</p>
      <p><strong>{{ lossText }}</strong></p>
    </div>

    <p v-if="game.announcement">
      {{ nameOf(game.announcement.player) }} announced <strong>{{ announced }}</strong>.
    </p>

    <template v-if="game.dice">
      <DiceRow :dice="game.dice" label="Hidden dice" />
      <p>Only you can see these dice.</p>
    </template>

    <template v-if="game.phase === 'roll'">
      <p><strong>{{ turnName }}</strong> starts{{ game.result ? ' the next round' : '' }}.</p>
      <button v-if="yourTurn" type="button" @click="play({ type: 'roll' })">Roll the dice</button>
    </template>
    <template v-else-if="game.phase === 'announce'">
      <AnnounceForm
        v-if="yourTurn"
        :previous="game.announcement"
        @announce="({ hand, faces }) => play({ type: 'announce', hand, faces })"
      />
      <p v-else>{{ turnName }} is choosing a hand to announce.</p>
    </template>
    <template v-else-if="game.phase === 'respond'">
      <template v-if="yourTurn">
        <p v-if="mustChallenge">Nothing ranks higher, so you can only challenge.</p>
        <p v-else>Accept to take the dice and announce a higher hand, or challenge to reveal them.</p>
        <div class="choices">
          <button v-if="!mustChallenge" type="button" @click="play({ type: 'accept' })">Accept</button>
          <button type="button" @click="play({ type: 'challenge' })">Challenge</button>
        </div>
      </template>
      <p v-else>Waiting for {{ turnName }} to {{ mustChallenge ? 'challenge' : 'accept or challenge' }}.</p>
    </template>
    <p v-else>{{ stoppedText }}</p>

    <p class="form-error" role="alert">{{ error }}</p>
  </section>
</template>

<script>
import { compareHands, higherAnnouncements } from '../../shared/hands.mjs'
import { describeDice, describeHand } from '../hand-names.js'
import AnnounceForm from './AnnounceForm.vue'
import DiceRow from './DiceRow.vue'

export default {
  name: 'RoundPanel',
  components: { AnnounceForm, DiceRow },
  data () {
    return {
      status: '',
      // True from this player's own action until the Game answers it.
      acted: false
    }
  },
  computed: {
    game () {
      return this.$store.state.session.session.game
    },
    you () {
      return this.$store.state.session.you
    },
    yourTurn () {
      return this.game.turn === this.you
    },
    turnName () {
      return this.game.turn === null ? null : this.nameOf(this.game.turn)
    },
    heading () {
      if (this.game.phase === 'stopped') return 'Play has stopped'
      return this.yourTurn ? 'Your turn' : `${this.turnName}'s turn`
    },
    mustChallenge () {
      return higherAnnouncements(this.game.announcement).length === 0
    },
    announced () {
      return describeHand(this.game.announcement)
    },
    challengeText () {
      const { challenger, announcement } = this.game.result
      return `${this.nameOf(challenger)} challenged ${this.nameOf(announcement.player)}, who announced ${describeHand(announcement)}.`
    },
    shownText () {
      const { result } = this.game
      const lower = compareHands(result, result.announcement) < 0
      return `The dice show ${describeHand(result)}, which is ${lower ? 'lower' : 'not lower'}.`
    },
    lossText () {
      return `${this.nameOf(this.game.result.loser)} puts a counter in the pot.`
    },
    stoppedText () {
      return `${this.nameOf(this.game.result.loser)} has no counters left, so play stops here.`
    },
    // What just happened and what comes next, as one text for screen readers. It names
    // hidden dice only when the server sent them to this player.
    statusText () {
      const { phase, announcement, dice, result } = this.game
      const next = this.yourTurn ? 'Your turn.' : `${this.turnName}'s turn.`
      if (phase === 'roll' || phase === 'stopped') {
        const outcome = result ? `${this.challengeText} ${this.shownText} ${this.lossText} ` : ''
        if (phase === 'stopped') return outcome + this.stoppedText
        return outcome + next + (this.yourTurn ? ' Roll the dice.' : '')
      }
      if (phase === 'announce') {
        if (this.yourTurn) {
          return announcement
            ? `You accepted. The dice show ${describeDice(dice)}. Announce a higher hand.`
            : `You rolled ${describeDice(dice)}. Announce a hand.`
        }
        return announcement
          ? `${this.turnName} accepted and is choosing a higher hand to announce.`
          : `${this.turnName} rolled the dice and is choosing a hand to announce.`
      }
      const announcer = announcement.player === this.you ? 'You' : this.nameOf(announcement.player)
      const choice = this.mustChallenge ? 'Nothing ranks higher, so you can only challenge.' : 'Accept or challenge.'
      return `${announcer} announced ${this.announced}. ${next}${this.yourTurn ? ` ${choice}` : ''}`
    },
    error () {
      const { error } = this.$store.state.session
      return error?.form === 'turn' ? error.message : ''
    }
  },
  watch: {
    statusText (text) {
      this.status = text
    },
    // The controls this player used are gone. Go on from the top of the Round.
    game () {
      if (!this.acted) return
      this.acted = false
      this.$nextTick(() => this.$refs.heading.focus())
    },
    error (error) {
      if (error) this.acted = false
    }
  },
  mounted () {
    // Filled in after the first render, as only changes are read out.
    this.$nextTick(() => { this.status = this.statusText })
  },
  methods: {
    nameOf (player) {
      return this.$store.state.session.session.players[player].name
    },
    play (message) {
      this.acted = true
      this.$store.dispatch('session/play', message)
    }
  }
}
</script>

<style scoped>
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

.form-error:empty {
  margin: 0;
}
</style>
