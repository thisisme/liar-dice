<template>
  <button v-if="offered" ref="button" type="button" @click="$store.dispatch('session/remove', player.name)">
    Remove {{ player.name }}
  </button>
</template>

<script>
// Lets the Host remove a player who is disconnected. Nothing for anyone else, Observers
// included, or once the Game is over: "Play again" then leaves the player out.
export default {
  name: 'RemovePlayer',
  props: {
    player: { type: Object, required: true }
  },
  // The button goes while it has focus, so the screen has to move focus on. The whole
  // screen can be going too.
  emits: ['focus-lost'],
  computed: {
    offered () {
      const { session, you } = this.$store.state.session
      return session.players[you]?.host === true && this.player.disconnected === true && session.game?.phase !== 'over'
    }
  },
  watch: {
    // Runs while the button is still on the screen.
    offered: 'passFocusOn'
  },
  beforeUnmount () {
    this.passFocusOn()
  },
  methods: {
    passFocusOn () {
      if (this.$refs.button && this.$refs.button === document.activeElement) this.$emit('focus-lost')
    }
  }
}
</script>

<style scoped>
button {
  display: block;
  margin-top: 0.25rem;
}
</style>
