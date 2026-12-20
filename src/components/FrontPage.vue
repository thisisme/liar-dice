<template>
  <main>
    <div class="sign">
      <img :src="CUP" alt="">
      <h1>Liar's Dice</h1>
    </div>
    <!-- Always present, so a refusal is read out even when focus cannot move to it -->
    <p class="visually-hidden" role="alert">{{ announcement }}</p>

    <!-- Always present, so that each change is read out. Only shown while the link opens -->
    <p :class="{ 'visually-hidden': !opening }" role="status">{{ statusReady ? status : '' }}</p>

    <!-- Before the forms, and read out with each button that would give the player a seat -->
    <p v-if="!keepsSeats && !opening" id="storage-notice" class="notice">
      <strong>This browser does not let the game keep your place.</strong>
      If you join here and the page is closed or reloaded, as a phone can do when it is locked,
      you cannot get back into the game. To keep your place, allow this site to store data in the
      browser settings and reload this page, or use another browser.
    </p>

    <section v-if="linkCode && !opening" aria-labelledby="join-link-heading">
      <h2 id="join-link-heading">Join session {{ linkCode }}</h2>
      <form novalidate @submit.prevent="join('join-link', linkCode, names.link)">
        <TextField
          id="join-link-name"
          ref="join-link-name"
          v-model="names.link"
          label="Your name"
          autocomplete="nickname"
          maxlength="20"
          :error="fieldError('join-link', 'name')"
        />
        <p v-if="formError('join-link')" class="form-error">{{ formError('join-link') }}</p>
        <button type="submit" :aria-describedby="seatDescription">Join session</button>
      </form>
      <p><a href="/">Start a new session instead</a></p>
    </section>

    <template v-else-if="!opening">
      <section aria-labelledby="create-heading">
        <h2 id="create-heading">Start a new session</h2>
        <form novalidate @submit.prevent="create">
          <TextField
            id="create-name"
            ref="create-name"
            v-model="names.create"
            label="Your name"
            autocomplete="nickname"
            maxlength="20"
            :error="fieldError('create', 'name')"
          />
          <p v-if="formError('create')" class="form-error">{{ formError('create') }}</p>
          <button type="submit" :aria-describedby="seatDescription">Create session</button>
        </form>
      </section>

      <section aria-labelledby="join-heading">
        <h2 id="join-heading">Join a session</h2>
        <form novalidate @submit.prevent="join('join', code, names.join)">
          <TextField
            id="join-code"
            ref="join-code"
            v-model="code"
            label="Session code"
            class="code-input"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="10"
            :error="fieldError('join', 'code')"
          />
          <TextField
            id="join-name"
            ref="join-name"
            v-model="names.join"
            label="Your name"
            autocomplete="nickname"
            maxlength="20"
            :error="fieldError('join', 'name')"
          />
          <p v-if="formError('join')" class="form-error">{{ formError('join') }}</p>
          <button type="submit" :aria-describedby="seatDescription">Join session</button>
        </form>
      </section>
    </template>
  </main>
</template>

<script>
import CUP from '../assets/table/cup.svg'
import TextField from './TextField.vue'

// How long the region for `status` is on the screen before its text. A screen reader that
// first finds the region with a text in it may not read that out. A page opened in a
// background tab is on the screen only once the player switches to it.
const STATUS_DELAY_MS = 150

export default {
  name: 'FrontPage',
  components: { TextField },
  data () {
    return {
      announcement: '',
      status: '',
      statusReady: false,
      code: '',
      names: { create: '', join: '', link: '' }
    }
  },
  computed: {
    linkCode () {
      return this.$store.state.session.linkCode
    },
    opening () {
      return this.$store.state.session.opening
    },
    error () {
      return this.$store.state.session.error
    },
    keepsSeats () {
      return this.$store.state.session.keepsSeats
    },
    seatDescription () {
      return this.keepsSeats ? null : 'storage-notice'
    }
  },
  watch: {
    // The form takes the place of the text. With a refusal, that is read out instead.
    opening () {
      this.status = this.linkCode && !this.error ? `Join session ${this.linkCode}. Type your name.` : ''
    },
    // Read out every refusal, the same one again too, and move to the field it is about.
    // This page can also open with one, when the player has just lost their seat.
    error: {
      immediate: true,
      handler (error) {
        this.announcement = ''
        if (!error) return
        // The link's Session does not exist, or has ended. The invite form has no code to
        // correct, so show the front page with the code and name kept, and the refusal
        // next to the code there.
        if (error.form === 'join-link' && error.field === 'code') {
          this.code = this.linkCode
          this.names.join = this.names.link
          this.status = ''
          this.$store.commit('session/linkDropped')
          return
        }
        this.$nextTick(() => {
          this.announcement = error.message
          if (error.field) this.$refs[`${error.form}-${error.field}`]?.focus()
        })
      }
    }
  },
  created () {
    this.CUP = CUP
    if (this.opening) this.status = `Opening session ${this.linkCode}…`
  },
  mounted () {
    // If the form is there by then, only the form is read out.
    this.showStatusSoon = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', this.showStatusSoon)
      this.statusTimer = setTimeout(() => { this.statusReady = true }, STATUS_DELAY_MS)
    }
    document.addEventListener('visibilitychange', this.showStatusSoon)
    this.showStatusSoon()
  },
  beforeUnmount () {
    document.removeEventListener('visibilitychange', this.showStatusSoon)
    clearTimeout(this.statusTimer)
  },
  methods: {
    fieldError (form, field) {
      return this.error?.form === form && this.error.field === field ? this.error.message : null
    },
    formError (form) {
      return this.error?.form === form && !this.error.field ? this.error.message : null
    },
    create () {
      this.$store.dispatch('session/create', { form: 'create', name: this.names.create })
    },
    join (form, code, name) {
      this.$store.dispatch('session/join', { form, code, name })
    }
  }
}
</script>

<style scoped>
.sign {
  display: flex;
  align-items: flex-end;
  gap: 0.75rem;
  margin-bottom: 1rem;
  border-bottom: 2px solid var(--brass-dark);
}

.sign img {
  width: 4.5rem;
  margin-bottom: -0.5rem;
}

.sign h1 {
  margin: 0;
  padding-bottom: 0.5rem;
  border: none;
  font-size: 2.5rem;
}
</style>
