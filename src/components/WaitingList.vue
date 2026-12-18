<template>
  <main>
    <h1 ref="heading" tabindex="-1">Waiting for players</h1>
    <p v-if="!keepsSeats" class="notice">
      <strong>This browser does not let the game keep your place.</strong>
      Keep this page open until the game ends: if it is closed or reloaded, as a phone can do
      when it is locked, you cannot get back in.
    </p>
    <p>Share the code or the link with the other players.</p>

    <p class="code-line">
      Session code
      <strong class="code">{{ session.code }}</strong>
    </p>

    <div class="field">
      <label for="share-link">Link to share</label>
      <input id="share-link" ref="link" type="text" readonly :value="link" @focus="$event.target.select()">
    </div>
    <button type="button" @click="copyLink">Copy link</button>

    <h2 id="players-heading" ref="players" tabindex="-1">Players</h2>
    <ol aria-labelledby="players-heading" class="players">
      <li v-for="(player, index) in session.players" :key="player.name">
        {{ player.name }}{{ index === you ? ' (you)' : '' }}
        <strong v-if="player.host" class="mark">Host</strong>
        <strong v-if="player.disconnected" class="mark">Disconnected</strong>
        <RemovePlayer :player="player" @focus-lost="$refs.players?.focus()" />
      </li>
    </ol>
    <p class="form-error" role="alert">{{ removeError }}</p>
    <p>{{ session.players.length }} of 8 places taken.</p>

    <form v-if="isHost" ref="start" @submit.prevent="start">
      <div class="field">
        <label for="starting-counters">Starting counters</label>
        <select
          id="starting-counters"
          ref="counters"
          v-model="counters"
          :aria-invalid="startError?.field === 'counters' ? 'true' : null"
          :aria-describedby="startError?.field === 'counters' ? 'start-error' : null"
        >
          <option v-for="count in 10" :key="count" :value="count">{{ count }}</option>
        </select>
        <p v-if="startError?.field === 'counters'" id="start-error" class="field-error">{{ startError.message }}</p>
      </div>
      <p v-if="!enoughPlayers" id="start-requirement">At least two players are needed to start the game.</p>
      <button
        type="submit"
        :disabled="!enoughPlayers"
        :aria-describedby="startDescription"
      >Start game</button>
      <p v-if="startError && !startError.field" id="start-error" class="form-error">{{ startError.message }}</p>
      <p class="visually-hidden" role="alert">{{ announcement }}</p>
    </form>
    <p v-else>The host starts the game.</p>

    <ScoreBoard />

    <p class="visually-hidden" role="status">{{ status }}</p>
  </main>
</template>

<script>
import { connectionNews } from '../connection-news.js'
import RemovePlayer from './RemovePlayer.vue'
import ScoreBoard from './ScoreBoard.vue'

export default {
  name: 'WaitingList',
  components: { RemovePlayer, ScoreBoard },
  data () {
    return {
      status: '',
      counters: 3,
      announcement: ''
    }
  },
  computed: {
    session () {
      return this.$store.state.session.session
    },
    you () {
      return this.$store.state.session.you
    },
    keepsSeats () {
      return this.$store.state.session.keepsSeats
    },
    isHost () {
      return this.session.players[this.you].host
    },
    enoughPlayers () {
      return this.session.players.length >= 2
    },
    startError () {
      const error = this.$store.state.session.error
      return error?.form === 'start' ? error : null
    },
    removeError () {
      return this.$store.state.session.removeError?.message
    },
    startDescription () {
      const ids = []
      if (!this.enoughPlayers) ids.push('start-requirement')
      if (this.startError && !this.startError.field) ids.push('start-error')
      return ids.join(' ') || null
    },
    link () {
      return `${location.origin}/?code=${this.session.code}`
    }
  },
  watch: {
    startError (error) {
      this.announcement = ''
      if (!error) return
      this.$nextTick(() => {
        this.announcement = error.message
        if (error.field === 'counters') this.$refs.counters.focus()
      })
    },
    // Another player became Host while this device was away. The form is about to go, so
    // if it has focus, go on from the top of the screen.
    isHost () {
      if (this.$refs.start?.contains(document.activeElement)) this.$refs.heading.focus()
    },
    // Read out who joins, leaves and returns, as the list changes without anyone acting
    // on this device.
    'session.players' (players, before) {
      const known = new Set(before.map(player => player.name))
      const joined = players.filter(player => !known.has(player.name)).map(player => player.name)
      const news = connectionNews(before, players, this.you)
      if (joined.length) news.unshift(`${joined.join(', ')} joined.`)
      if (news.length) this.status = news.join(' ')
    }
  },
  mounted () {
    // The form that had focus is gone. Start reading at the new screen.
    this.$refs.heading.focus()
  },
  methods: {
    start () {
      if (this.isHost && this.enoughPlayers) this.$store.dispatch('session/start', this.counters)
    },
    async copyLink () {
      try {
        await navigator.clipboard.writeText(this.link)
        this.status = 'Link copied.'
      } catch {
        this.$refs.link.focus()
        this.status = 'The link could not be copied. It is selected, so you can copy it yourself.'
      }
    }
  }
}
</script>

<style scoped>
.mark {
  margin-inline-start: 0.25em;
  padding-inline: 0.3em;
  border: 1px solid currentColor;
  border-radius: 0.25em;
  font-size: 0.875em;
}
</style>
