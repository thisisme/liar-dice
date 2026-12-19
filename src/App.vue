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
  <!-- Here, so that each moment plays to its end also when the screen changes, as when the
       Host plays again right after the last Challenge -->
  <TableMoment
    v-for="{ moments, id } in playing"
    :key="id"
    :moments="moments"
    @done="playing = playing.filter(other => other.id !== id)"
  />
</template>

<script>
import FrontPage from './components/FrontPage.vue'
import GameScreen from './components/GameScreen.vue'
import SeatElsewhere from './components/SeatElsewhere.vue'
import TableMoment from './components/TableMoment.vue'
import WaitingList from './components/WaitingList.vue'
import { listenForPlayer, playSound } from './sound.js'
import { momentsBetween } from './table-moments.js'

export default {
  name: 'app',
  components: { FrontPage, GameScreen, SeatElsewhere, TableMoment, WaitingList },
  data () {
    return {
      connectionStatus: '',
      // The physical moments that are playing, as { moments, id }, each until it is done:
      // the next throw can come before a Challenge has shown its Counter drop.
      playing: [],
      played: 0
    }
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
    addressCode () {
      return this.$store.state.session.addressCode
    },
    game () {
      return this.$store.state.session.session?.game ?? null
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
    // Nothing plays when a Game starts or ends, or when this page opens one.
    game (game, before) {
      const moments = game && before ? momentsBetween(before, game) : []
      if (!moments.length) return
      this.played++
      this.playing = [...this.playing, { moments, id: this.played }]
      for (const { name } of moments) playSound(name)
    },
    addressCode (code) {
      history.replaceState(null, '', code ? `/?code=${encodeURIComponent(code)}` : '/')
    }
  },
  created () {
    listenForPlayer()
    this.$store.dispatch('session/connect')
  }
}
</script>

<style>
/* A late-night bar table: dark worn wood lit from the top left, ivory paper, brass and
   leather. Where the theme and readability conflict, readability wins: every colour pair
   here meets WCAG 2.2 AA on the lightest part of the wood. */
:root {
  --wood: #2b180d;
  --text: #f3e6c8;
  --brass: #d6ad55;
  --brass-text: #ebcd82;
  --brass-dark: #6e4f1a;
  --ink: #1e1208;
  --paper: #f6ecd6;
  --leather: #3a1610;
  --error: #ffb3a3;
  --error-on-paper: #8a1611;
  --focus: #fff3d1;
  --heading-font: 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif;

  color-scheme: dark;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  background-color: var(--wood);
  background-image:
    radial-gradient(ellipse 130% 70% at 10% 0%, rgb(255 196 120 / 14%), transparent 70%),
    radial-gradient(ellipse at 50% 30%, transparent 55%, rgb(0 0 0 / 45%)),
    url('./assets/table/wood.svg');
  color: var(--text);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-size: 1rem;
  line-height: 1.5;
  /* Names and codes come from players: let any of them wrap on a narrow screen. */
  overflow-wrap: anywhere;
}

#app {
  max-width: 30rem;
  margin: 0 auto;
  padding: 1rem 1rem 3rem;
}

h1,
h2,
h3,
caption {
  color: var(--brass-text);
  font-family: var(--heading-font);
  letter-spacing: 0.01em;
}

h1 {
  margin: 0.5rem 0 1rem;
  padding-bottom: 0.25rem;
  border-bottom: 2px solid var(--brass-dark);
  font-size: 2rem;
  line-height: 1.2;
}

h2 {
  margin: 1.5rem 0 0.5rem;
  font-size: 1.375rem;
  line-height: 1.25;
}

h3 {
  margin: 1rem 0 0.25rem;
  font-size: 1.125rem;
}

/* A brass inlay between the parts of a screen */
section + section {
  margin-top: 2rem;
  border-top: 4px double var(--brass-dark);
}

a {
  color: var(--brass-text);
  text-underline-offset: 0.2em;
}

:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}

/* Headings take focus only so a new screen is read from the top; they are not controls. */
[tabindex='-1']:focus {
  outline: none;
}

.field {
  margin-bottom: 1rem;
}

.field label {
  display: block;
  font-weight: 600;
}

/* Slips of ivory paper on the table */
.field input,
.field select {
  min-height: 2.75rem;
  padding: 0.5rem;
  border: 2px solid #5a3a1c;
  border-radius: 0.2rem;
  background: var(--paper);
  box-shadow: inset 0 1px 3px rgb(0 0 0 / 30%);
  color: var(--ink);
  color-scheme: light;
  /* 16px or more stops iOS Safari zooming into the field */
  font: inherit;
}

.field input {
  width: 100%;
}

/* With large text, a select as wide as its longest option would push the screen sideways.
   The open list still shows each option in full. */
.field select {
  max-width: 100%;
}

.field [aria-invalid='true'] {
  border-color: var(--error-on-paper);
  border-width: 3px;
}

.code-input {
  text-transform: uppercase;
  letter-spacing: 0.15em;
}

.field-error,
.form-error {
  margin: 0.25rem 0 0;
  color: var(--error);
  font-weight: 600;
}

.form-error {
  margin-bottom: 1rem;
}

.form-error:empty {
  margin: 0;
}

/* Brass plates, pressed into the table when used */
button {
  min-height: 2.75rem;
  padding: 0.5rem 1.25rem;
  border: 1px solid var(--brass-dark);
  border-radius: 0.2rem;
  background: var(--brass);
  box-shadow: 0 3px 0 #4a320d, 0 4px 6px rgb(0 0 0 / 45%);
  color: var(--ink);
  font: inherit;
  font-weight: 700;
  letter-spacing: 0.02em;
  cursor: pointer;
}

button:active:not(:disabled) {
  box-shadow: 0 1px 0 #4a320d, 0 1px 2px rgb(0 0 0 / 45%);
  transform: translateY(2px);
}

button:disabled {
  border-color: #4a4033;
  background: #6d604e;
  box-shadow: none;
  color: #f3eadb;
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

/* The code is stamped on a small brass plate, screwed to the table */
.code {
  display: block;
  width: fit-content;
  max-width: 100%;
  margin-top: 0.25rem;
  padding: 0.1em 1em 0.1em 1.2em;
  border: 1px solid var(--brass-dark);
  border-radius: 0.15rem;
  background-color: var(--brass);
  background-image:
    radial-gradient(circle at 0.45em 50%, var(--brass-dark) 0.1em, transparent 0.13em),
    radial-gradient(circle at calc(100% - 0.45em) 50%, var(--brass-dark) 0.1em, transparent 0.13em);
  box-shadow: 0 2px 4px rgb(0 0 0 / 50%);
  color: var(--ink);
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 2rem;
  letter-spacing: 0.2em;
}

.players {
  margin: 0;
  padding-left: 1.75rem;
  font-size: 1.125rem;
}

.players li {
  padding-block: 0.375rem;
  border-bottom: 1px solid rgb(201 154 104 / 30%);
}

/* A stamped tag next to a player's name: Host, Out, Current turn, Disconnected, Removed */
.mark {
  display: inline-block;
  margin-inline-start: 0.25em;
  padding-inline: 0.35em;
  border: 1px solid currentcolor;
  border-radius: 0.2em;
  color: var(--brass-text);
  font-size: 0.875rem;
  line-height: 1.4;
}

/* A leather-lined dice tray, stitched at the edge */
.tray {
  margin-block: 0.75rem;
  padding: 0.875rem;
  border-radius: 0.5rem;
  outline: 1px dashed rgb(201 154 104 / 70%);
  outline-offset: -6px;
  background-color: var(--leather);
  background-image: radial-gradient(ellipse at 25% 15%, rgb(255 170 120 / 9%), transparent 70%);
  box-shadow: inset 0 2px 10px rgb(0 0 0 / 75%), 0 1px 0 rgb(255 220 170 / 12%);
}

.tray p {
  margin: 0.25rem 0;
}

/* A note on ivory paper, laid on top of the table */
.banner {
  margin: 0 0 1rem;
  padding: 0.75rem;
  border-left: 6px solid var(--error-on-paper);
  border-radius: 0.15rem;
  background: var(--paper);
  box-shadow: 0 2px 6px rgb(0 0 0 / 55%);
  color: var(--error-on-paper);
  font-weight: 600;
}

/* A note on ivory paper that warns but does not refuse */
.notice {
  margin: 0 0 1rem;
  padding: 0.75rem;
  border-left: 6px solid var(--brass-dark);
  border-radius: 0.15rem;
  background: var(--paper);
  box-shadow: 0 2px 6px rgb(0 0 0 / 55%);
  color: var(--ink);
}

.notice strong {
  display: block;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (forced-colors: active) {
  .tray,
  .code {
    border: 1px solid CanvasText;
  }
}
</style>
