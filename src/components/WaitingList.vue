<template>
  <main>
    <h1 ref="heading" tabindex="-1">Waiting for players</h1>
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

    <h2 id="players-heading">Players</h2>
    <ol aria-labelledby="players-heading" class="players">
      <li v-for="(player, index) in session.players" :key="player.name">{{ describe(player, index) }}</li>
    </ol>
    <p>{{ session.players.length }} of 8 places taken.</p>

    <p class="visually-hidden" role="status">{{ status }}</p>
  </main>
</template>

<script>
export default {
  name: 'WaitingList',
  data () {
    return {
      status: ''
    }
  },
  computed: {
    session () {
      return this.$store.state.session.session
    },
    link () {
      return `${location.origin}/?code=${this.session.code}`
    }
  },
  watch: {
    // Read out who joins, as the list changes without anyone acting on this device.
    'session.players' (players, before) {
      const known = new Set(before.map(player => player.name))
      const joined = players.filter(player => !known.has(player.name)).map(player => player.name)
      if (joined.length) this.status = `${joined.join(', ')} joined.`
    }
  },
  mounted () {
    // Reloading keeps the link on screen, ready to join again.
    history.replaceState(null, '', this.link)
    // The form that had focus is gone. Start reading at the new screen.
    this.$refs.heading.focus()
  },
  methods: {
    describe (player, index) {
      const tags = []
      if (player.host) tags.push('host')
      if (index === this.$store.state.session.you) tags.push('you')
      return tags.length ? `${player.name} (${tags.join(', ')})` : player.name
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
