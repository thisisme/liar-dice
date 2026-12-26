<template>
  <section aria-labelledby="round-heading">
    <h2 id="round-heading" ref="heading" tabindex="-1">{{ heading }}</h2>
    <!-- Always present, so each change is read out to a player who did not cause it -->
    <p class="visually-hidden" role="status">{{ status }}</p>

    <p v-if="waiting.length">
      <strong>{{ waiting.join(' ') }}</strong>
    </p>

    <div v-if="game.result">
      <p>{{ challengeText }}</p>
      <div class="tray">
        <DiceRow :dice="game.result.dice" label="Revealed dice" />
      </div>
      <p>{{ shownText }}</p>
      <p><strong>{{ lossText }}</strong></p>
      <p v-if="outText">{{ outText }}</p>
    </div>

    <p v-for="text in seatNews" :key="text">{{ text }}</p>

    <p v-if="youAreOut && game.phase !== 'over'">You are out of the game, but you can keep watching.</p>
    <p v-if="watchingText">{{ watchingText }}</p>
    <p v-if="nextGameText">{{ nextGameText }}</p>

    <p v-if="game.announcement" class="call">
      {{ nameOf(game.announcement.player) }} announced <strong>{{ announced }}</strong>.
    </p>

    <ul v-if="rerollTexts.length" class="rerolls">
      <li v-for="(text, index) in rerollTexts" :key="index">{{ text }}</li>
    </ul>

    <RerollForm
      v-if="canReroll"
      :dice="game.dice"
      :face-up="game.faceUp"
      :thrown="game.thrown"
      @reroll="play"
    />
    <div v-else-if="underCup || hiddenDice.length || game.openDice" class="tray dice-in-play">
      <img v-if="underCup" class="cup" :src="CUP" alt="">
      <div>
        <template v-if="hiddenDice.length">
          <DiceRow :dice="hiddenDice" label="Hidden dice" />
          <p>Only you can see these dice.</p>
        </template>
        <template v-if="game.openDice">
          <DiceRow :dice="game.openDice" label="Open dice" />
          <p>Everyone can see {{ game.openDice.length === 1 ? 'this die' : 'these dice' }}.</p>
        </template>
      </div>
    </div>

    <template v-if="game.phase === 'roll'">
      <p><strong>{{ turnName }}</strong> starts{{ game.result || cancelledText || droppedText ? ' the next round' : '' }}.</p>
      <button v-if="yourTurn" type="button" @click="play({ type: 'roll' })">Roll the dice</button>
    </template>
    <template v-else-if="game.phase === 'announce'">
      <AnnounceForm
        v-if="yourTurn"
        :previous="game.announcement"
        @announce="({ hand, faces, kickers }) => play({ type: 'announce', hand, faces, kickers })"
      />
      <!-- Says what the cup or die showed: no moment is only a picture or a sound -->
      <p v-else>{{ turnName }} {{ game.announcement ? 'accepted and is choosing a higher' : 'rolled the dice and is choosing a' }} hand to announce.</p>
    </template>
    <template v-else-if="game.phase === 'respond'">
      <template v-if="yourTurn">
        <p v-if="mustChallenge">Nothing ranks higher, so you can only challenge.</p>
        <p v-else>Accept to take the dice, reroll any you like and announce a higher hand, or challenge to reveal them.</p>
        <div class="choices">
          <button v-if="!mustChallenge" type="button" @click="play({ type: 'accept' })">Accept</button>
          <button type="button" @click="play({ type: 'challenge' })">Challenge</button>
        </div>
      </template>
      <p v-else>Waiting for {{ turnName }} to {{ mustChallenge ? 'challenge' : 'accept or challenge' }}.</p>
    </template>
    <template v-else>
      <button v-if="players[you]?.host" type="button" @click="play({ type: 'play-again' })">Play again</button>
      <p v-else>The host can start another game.</p>
    </template>

    <p class="form-error" role="alert">{{ error }}</p>
  </section>
</template>

<script>
import { compareHands, higherAnnouncements } from '../../shared/hands.mjs'
import { connectionNews, nextGameNews, removedText, watchingNews } from '../connection-news.js'
import { describeDice, describeHand } from '../hand-names.js'
import CUP from '../assets/table/cup.svg'
import AnnounceForm from './AnnounceForm.vue'
import DiceRow from './DiceRow.vue'
import RerollForm from './RerollForm.vue'

// Why a player who was dropped watches, or is not in this Game.
const DROPPED_YOU = 'You were dropped from the game after being away for a whole round'

export default {
  name: 'RoundPanel',
  components: { AnnounceForm, DiceRow, RerollForm },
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
    players () {
      return this.$store.state.session.session.players
    },
    you () {
      return this.$store.state.session.you
    },
    youAreOut () {
      return this.you !== null && this.players[this.you].counters === 0
    },
    // Why this Observer watches, and until when.
    watchingText () {
      const { watching } = this.$store.state.session
      if (!watching) return ''
      const why = watching.dropped
        ? `${DROPPED_YOU}, so you are watching it.`
        : watching.removed
          ? 'The host removed you while you were away, so you are watching this game.'
          : watching.unwatched
            ? 'The host removed you from watching this game while you were away. You are watching it again as someone new.'
            : 'You are watching this game.'
      return `${why} You join it, last in play order, when the round in progress is complete.`
    },
    // For a player who joined once the Game was over: that they are in the next one, and
    // why they were not in this one if the Host removed them from it.
    nextGameText () {
      if (!this.players[this.you]?.nextGame) return ''
      const { removed, dropped, unwatched } = this.$store.state.session
      const why = dropped
        ? `${DROPPED_YOU}. `
        : removed
          ? 'The host removed you while you were away. '
          : unwatched ? 'The host removed you from watching this game while you were away. ' : ''
      return `${why}You are in the waiting list for the next game.`
    },
    // An Observer has no Turn, also not once the Game is over and it is nobody's.
    yourTurn () {
      return this.you !== null && this.game.turn === this.you
    },
    observers () {
      return this.$store.state.session.session.observers ?? []
    },
    turnName () {
      return this.game.turn === null ? null : this.nameOf(this.game.turn)
    },
    heading () {
      if (this.game.phase === 'over') return this.winnerText
      return this.yourTurn ? 'Your turn' : `${this.turnName}'s turn`
    },
    // Why nobody can play on, while the Game waits for a disconnected player.
    waiting () {
      if (!this.players[this.game.turn]?.disconnected) return []
      return [`${this.turnName} is disconnected.`, 'The game waits until they are back or the host removes them.']
    },
    // Once you have Accepted, while there are dice you have not thrown this Turn. There
    // are no dice while the connection is lost.
    canReroll () {
      const { phase, announcement, dice, thrown = [] } = this.game
      return phase === 'announce' && this.yourTurn && announcement !== undefined && dice !== undefined && thrown.length < 5
    },
    // Dice are in play that this player cannot see: they are under the cup.
    underCup () {
      const { phase, openDice = [] } = this.game
      return ['announce', 'respond'].includes(phase) && !this.hiddenDice.length && openDice.length < 5
    },
    hiddenDice () {
      const { dice = [], faceUp = [] } = this.game
      return dice.filter((_, place) => !faceUp.includes(place))
    },
    // The player who Accepted last, whose Rerolls are shown.
    roller () {
      const { phase, turn, announcement } = this.game
      return phase === 'announce' ? turn : announcement?.player
    },
    // Each of their Rerolls. Only that player gets the faces of their Hidden rolls from
    // the server.
    rerollTexts () {
      const { rerolls = [] } = this.game
      return rerolls.map(this.rerollText)
    },
    mustChallenge () {
      return higherAnnouncements(this.game.announcement).length === 0
    },
    announced () {
      return describeHand(this.game.announcement)
    },
    announcementText () {
      const { announcement } = this.game
      return `${announcement.player === this.you ? 'You' : this.nameOf(announcement.player)} announced ${this.announced}.`
    },
    challengeText () {
      const { challenger, announcement } = this.game.result
      return `${this.nameOf(challenger)} challenged ${this.nameOf(announcement.player)}, who announced ${describeHand(announcement)}.`
    },
    // Names the leftover dice of the Hand only when they decide the Challenge: when the
    // Hand and its faces are the ones announced.
    shownText () {
      const { result } = this.game
      const { hand, faces, kickers, announcement } = result
      const lower = compareHands(result, announcement) < 0
      const decides = hand === announcement.hand && faces.every((face, index) => face === announcement.faces[index])
      return `The dice show ${describeHand({ hand, faces, kickers: decides ? kickers : [] })}, which is ${lower ? 'lower' : 'not lower'}.`
    },
    lossText () {
      return `${this.nameOf(this.game.result.loser)} puts a counter in the pot.`
    },
    // Empty if the player who lost the Counter had more, also if the Host removed them since.
    outText () {
      const { loser, out } = this.game.result
      return out ? this.countersText(loser) : ''
    },
    // Empty unless the Host removed a player on whom the Round depended. The result of the
    // Round before can still be on the screen.
    cancelledText () {
      const { cancelled } = this.game
      return cancelled === undefined ? '' : `${removedText(this.players[cancelled])} The round is cancelled, and nobody loses a counter for it.`
    },
    // Empty unless players were dropped for being away when the last Round was complete,
    // until the next starter rolls.
    droppedText () {
      const { dropped = [] } = this.game
      if (dropped.length === 1) return removedText(this.players[dropped[0]])
      if (!dropped.length) return ''
      const names = dropped.map(this.nameOf)
      return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} were dropped from the game after being away for a whole round.`
    },
    // Empty unless Observers were seated when the last Round was complete, until the next
    // starter rolls. They all have the same Counters.
    seatedText () {
      const { seated = [] } = this.game
      if (!seated.length) return ''
      const youToo = seated.includes(this.you)
      const names = [...(youToo ? ['You'] : []), ...seated.filter(player => player !== this.you).map(this.nameOf)]
      const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      const join = names.length === 1 && !youToo ? 'joins' : 'join'
      const { seatedWith } = this.players[seated[0]]
      const each = names.length > 1 ? ' each' : ''
      return `${who} ${join} the game, last in play order, with ${seatedWith} ${seatedWith === 1 ? 'counter' : 'counters'}${each}.`
    },
    // Who lost or took a seat since the last throw, in the order it happened. A Round
    // cancelled while the Game goes on seats the Observers after the removal, but one that
    // ends the Game seats nobody: those still named were seated before it.
    seatNews () {
      const { cancelledText, droppedText, seatedText } = this
      const texts = this.game.phase === 'over'
        ? [seatedText, cancelledText, droppedText]
        : [cancelledText, droppedText, seatedText]
      return texts.filter(Boolean)
    },
    winnerText () {
      return `${this.nameOf(this.game.winner)} wins the game`
    },
    // What just happened and what comes next, as one text for screen readers. It names
    // hidden dice only when the server sent them to this player.
    statusText () {
      const { phase, announcement, dice, result, rerolls } = this.game
      const next = this.yourTurn ? 'Your turn.' : `${this.turnName}'s turn.`
      if (phase === 'announce' && this.yourTurn && !dice) return ''
      if (phase === 'roll' || phase === 'over') {
        const outcome = result ? [this.challengeText, this.shownText, this.lossText, this.outText] : []
        const then = phase === 'over' ? `${this.winnerText}.` : next + (this.yourTurn ? ' Roll the dice.' : '')
        return [...outcome, ...this.seatNews, then].filter(Boolean).join(' ')
      }
      if (phase === 'announce' && rerolls) {
        // The count also makes every text differ from the last, so that each is read out.
        const thrown = rerolls.reduce((total, { count }) => total + count, 0)
        return `${this.rerollTexts.at(-1)} ${thrown} of 5 dice thrown this turn.` +
          (this.yourTurn ? ` Your dice show ${describeDice(dice)}.` : '')
      }
      if (phase === 'announce') {
        if (this.yourTurn) {
          return announcement
            ? `You accepted. The dice show ${describeDice(dice)}. Reroll any of them, or announce a higher hand.`
            : `You rolled ${describeDice(dice)}. Announce a hand.`
        }
        return announcement
          ? `${this.turnName} accepted and is choosing a higher hand to announce.`
          : `${this.turnName} rolled the dice and is choosing a hand to announce.`
      }
      const choice = this.mustChallenge ? 'Nothing ranks higher, so you can only challenge.' : 'Accept or challenge.'
      return `${this.announcementText} ${next}${this.yourTurn ? ` ${choice}` : ''}`
    },
    // What happened earlier in the Round that the screen still shows. A player who was away
    // may have missed it, and one who reloads has it read out again. `event` tells
    // whether it is news: for the Announcement with the player's place. A Reroll has its
    // number in the Game, as the same player can make the same Reroll again on a later
    // Turn, and its hidden dice go and come back with the connection.
    earlier () {
      const { rerolls = [] } = this.game
      const announced = this.game.announcement ? this.announcementText : ''
      return [
        { text: announced, event: announced && `${this.game.announcement.player} ${announced}` },
        ...rerolls.map(reroll => ({ text: this.rerollText(reroll), event: `reroll ${reroll.number}` }))
      ]
    },
    // All that is read out when it changes. Any of it can change at once, for a player who
    // was away in between.
    readable () {
      return {
        status: this.statusText,
        earlier: this.earlier,
        waiting: this.waiting,
        players: this.players,
        observers: this.observers,
        counters: this.players.map(({ counters }) => counters),
        you: this.you,
        watchingText: this.watchingText
      }
    },
    error () {
      const { error } = this.$store.state.session
      return error?.form === 'turn' ? error.message : ''
    }
  },
  watch: {
    readable (_, before) {
      const news = this.newsSince(before)
      // Also when the news is an empty text, or there is none as the connection was lost:
      // hidden dice must not stay here.
      if (news.length || this.$store.state.session.offline) this.status = news.join(' ')
    },
    // The controls this player used are gone, so go on from the top of the Round. After
    // a Reroll they are still there while any die is left to throw.
    game (game) {
      // A control can also go without an action that was answered here, as when this
      // player was away in between.
      const focused = this.$el.contains(document.activeElement) ? document.activeElement : null
      this.$nextTick(() => { if (focused && !focused.isConnected) this.$refs.heading.focus() })
      // The change may be another player's, with the answer to this one's action to come.
      if (!this.acted || this.$store.state.session.pending) return
      this.acted = false
      if (game.rerolls && this.canReroll) return
      this.$nextTick(() => this.$refs.heading.focus())
    },
    error (error) {
      if (error) this.acted = false
    }
  },
  created () {
    this.CUP = CUP
  },
  mounted () {
    // This player may have been away since before the Game started, so compare with its
    // start: everyone was there with all their Counters, or those they were seated with.
    // Who was connected then and who was Host is known only if this page showed the
    // waiting list.
    const { session, playersBefore } = this.$store.state.session
    const start = {
      status: '',
      earlier: [],
      waiting: [],
      players: playersBefore ?? this.players.map(player => ({ ...player, disconnected: false, removed: false })),
      // Who watches is on the screen, and why this player does.
      observers: this.observers,
      you: this.you,
      watchingText: this.watchingText,
      // Players seated during the Game had fewer.
      counters: this.players.map(({ seatedWith }) => seatedWith ?? session.startingCounters)
    }
    // Filled in after the first render, as only changes are read out.
    this.$nextTick(() => { this.status = this.newsSince(start).join(' ') })
  },
  methods: {
    nameOf (player) {
      return this.players[player].name
    },
    rerollText ({ type, count, faces }) {
      const who = this.roller === this.you ? 'You' : this.nameOf(this.roller)
      const roll = type === 'open' ? 'an open roll' : `a hidden roll of ${count} ${count === 1 ? 'die' : 'dice'}`
      return `${who} made ${roll}${faces ? `: ${describeDice(faces)}` : ''}.`
    },
    countersText (player) {
      const { counters } = this.players[player]
      if (counters === 0) return `${this.nameOf(player)} has no counters left and is out of the game.`
      return `${this.nameOf(player)} now has ${counters} ${counters === 1 ? 'counter' : 'counters'}.`
    },
    // What changed since `before`, an earlier `readable`, as texts for screen readers.
    newsSince (before) {
      const { status, earlier, waiting, players, observers, counters } = this.readable
      const loser = this.game.result?.loser
      const missed = [
        // `status` says who put the last Counter in the Pot while the result is on the screen.
        ...counters.flatMap((left, player) => {
          // Who was removed is said below.
          if (this.players[player].removed) return []
          const lost = before.counters[player] - left
          const text = this.countersText(player)
          return lost > (player === loser ? 1 : 0) && !status.includes(text) ? [text] : []
        }),
        // `status` can repeat the last of these that has its text: two Rerolls can have the same.
        ...earlier.filter(({ text, event }, index) => {
          const said = status.includes(text) && earlier.findLastIndex(other => other.text === text) === index
          return event !== before.earlier[index]?.event && !said
        }).map(({ text }) => text)
      ]
      const played = missed.length > 0 || status !== before.status
      const waits = waiting.length > 0 && (played || waiting[0] !== before.waiting[0])
      const news = [...(played ? [...missed, status] : []), ...(waits ? waiting : [])]
      // That a player disconnected is already said if the Game waits for them, that one was
      // removed if that cancelled the Round, and that players were dropped at its end.
      const { cancelled, dropped = [] } = this.game
      const told = played ? [...(this.cancelledText ? [cancelled] : []), ...dropped] : []
      const said = [...news, ...told.map(player => removedText(players[player]))]
      // A player who now watches, as the Host removed them or they were dropped while this page
      // was away, hears why, and nothing about the place they had.
      const watchingNow = this.watchingText && this.watchingText !== before.watchingText
      if (watchingNow) news.push(this.watchingText)
      const left = before.you !== null && before.you !== this.you ? before.players[before.you]?.name : undefined
      const aboutYou = left === undefined
        ? []
        : [`${left} is no longer in the session.`, `${left} is disconnected.`, `${left} is back.`, removedText({ name: left }), removedText({ name: left, dropped: true })]
      news.push(...connectionNews(before.players, players, this.you).filter(text => !said.includes(text) && !aboutYou.includes(text)))
      news.push(...watchingNews(before.observers, observers, this.$store.state.session.watching?.place, players))
      news.push(...nextGameNews(before.players, players, this.you))
      // An Observer who is in the next Game now that this one is over.
      if (this.nextGameText && !before.players[this.you]?.nextGame) news.push(this.nextGameText)
      return news
    },
    play (message) {
      this.$store.dispatch('session/play', message)
      this.acted = this.$store.state.session.pending
    }
  }
}
</script>

<style scoped>
.call strong {
  color: var(--brass-text);
  font-family: var(--heading-font);
  font-size: 1.125rem;
}

.dice-in-play {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.dice-in-play > div {
  flex: 1;
  min-width: 0;
}

.cup {
  flex: none;
  width: 3.5rem;
}

.rerolls {
  padding-inline-start: 1.5rem;
}
</style>
