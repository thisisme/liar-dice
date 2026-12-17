<!-- No wrapper element: Vue 3 mounts inside #app from index.html, which the styles below target. -->
<template>
  <p v-if="offline === 'lost'" class="banner" role="alert">
    The connection to the game was lost. Connecting again…
  </p>
  <!-- Always present, so that it is read out when the banner goes -->
  <p class="visually-hidden" role="status">{{ connectionStatus }}</p>
  <SeatElsewhere v-if="offline === 'replaced'" />
  <GameScreen v-else-if="gameStarted" />
  <WaitingList v-else-if="joined" />
  <FrontPage v-else />
</template>

<script>
import FrontPage from './components/FrontPage.vue'
import GameScreen from './components/GameScreen.vue'
import SeatElsewhere from './components/SeatElsewhere.vue'
import WaitingList from './components/WaitingList.vue'

export default {
  name: 'app',
  components: { FrontPage, GameScreen, SeatElsewhere, WaitingList },
  data () {
    return { connectionStatus: '' }
  },
  computed: {
    joined () {
      return this.$store.state.session.session !== null
    },
    gameStarted () {
      return this.$store.state.session.session?.game != null
    },
    pageTitle () {
      if (this.$store.state.session.session?.game?.phase === 'over') return "Game over – Liar's Dice"
      if (this.gameStarted) return "Game in progress – Liar's Dice"
      if (this.joined) return "Waiting for players – Liar's Dice"
      return "Liar's Dice"
    },
    offline () {
      return this.$store.state.session.offline
    },
    // The Session in which this device has a seat, or may have one after a Join that got
    // no answer.
    seatCode () {
      const { session, lostJoin } = this.$store.state.session
      return session?.code ?? lostJoin
    }
  },
  watch: {
    pageTitle: {
      immediate: true,
      handler (title) {
        document.title = title
      }
    },
    offline (offline, before) {
      this.connectionStatus = before === 'lost' && !offline ? 'You are connected again.' : ''
    },
    // Reloading opens the Session again, whichever screen is showing.
    seatCode (code) {
      if (code) history.replaceState(null, '', `/?code=${encodeURIComponent(code)}`)
    }
  },
  created () {
    this.$store.dispatch('session/connect')
  }
}
</script>

<style lang="scss">
$text: #1b1b1b;
$background: #f7f5f0;
$accent: #1f4e8c;
$error: #a4161a;

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: $background;
  color: $text;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: 1rem;
  line-height: 1.5;
  // Names and codes come from players: let any of them wrap on a narrow screen.
  overflow-wrap: anywhere;
}

#app {
  max-width: 30rem;
  margin: 0 auto;
  padding: 1rem;
}

h1 {
  font-size: 1.75rem;
  margin: 0.5rem 0 1rem;
}

h2 {
  font-size: 1.25rem;
  margin: 1.5rem 0 0.5rem;
}

section + section {
  margin-top: 2rem;
  border-top: 1px solid #8a8a8a;
}

a {
  color: $accent;
}

:focus-visible {
  outline: 3px solid $accent;
  outline-offset: 2px;
}

// Headings take focus only so a new screen is read from the top; they are not controls.
[tabindex='-1']:focus {
  outline: none;
}

.field {
  margin-bottom: 1rem;

  label {
    display: block;
    font-weight: 600;
  }

  input,
  select {
    min-height: 2.75rem;
    padding: 0.5rem;
    border: 2px solid #595959;
    border-radius: 0.25rem;
    background: #fff;
    color: $text;
    // 16px or more stops iOS Safari zooming into the field
    font: inherit;
  }

  input {
    width: 100%;
  }

  [aria-invalid='true'] {
    border-color: $error;
  }
}

.code-input {
  text-transform: uppercase;
  letter-spacing: 0.15em;
}

.field-error,
.form-error {
  margin: 0.25rem 0 0;
  color: $error;
  font-weight: 600;
}

.form-error {
  margin-bottom: 1rem;
}

button {
  min-height: 2.75rem;
  padding: 0.5rem 1.25rem;
  border: none;
  border-radius: 0.25rem;
  background: $accent;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

button:disabled {
  background: #595959;
  cursor: default;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

.code-line {
  margin: 1rem 0;
}

.code {
  display: block;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 2rem;
  letter-spacing: 0.2em;
}

.players {
  padding-left: 1.5rem;
  font-size: 1.125rem;
}

.banner {
  margin: 0 0 1rem;
  padding: 0.75rem;
  border: 2px solid $error;
  border-radius: 0.25rem;
  background: #fff;
  color: $error;
  font-weight: 600;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
