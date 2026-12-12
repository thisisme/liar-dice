<template>
  <main>
    <h1>Liar's Dice</h1>
    <!-- Always present, so a refusal is read out even when focus cannot move to it -->
    <p class="visually-hidden" role="alert">{{ announcement }}</p>

    <section v-if="linkCode" aria-labelledby="join-link-heading">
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
        <button type="submit">Join session</button>
      </form>
      <p><a href="/">Start a new session instead</a></p>
    </section>

    <template v-else>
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
          <button type="submit">Create session</button>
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
          <button type="submit">Join session</button>
        </form>
      </section>
    </template>
  </main>
</template>

<script>
import TextField from './TextField.vue'

// A Session link carries its code: /?code=ABCDE. Anything else in the link is
// ignored, so the front page is shown instead.
function codeFromLink () {
  const code = new URLSearchParams(location.search).get('code')?.trim().toUpperCase()
  return /^[A-Z]{5}$/.test(code) ? code : null
}

export default {
  name: 'FrontPage',
  components: { TextField },
  data () {
    return {
      linkCode: codeFromLink(),
      announcement: '',
      code: '',
      names: { create: '', join: '', link: '' }
    }
  },
  computed: {
    error () {
      return this.$store.state.session.error
    }
  },
  watch: {
    // Read out every refusal, the same one again too, and move to the field it is about.
    error (error) {
      this.announcement = ''
      if (!error) return
      // The link's Session does not exist, as with an old link after the server
      // restarted. The invite form has no code to correct, so show the front page
      // with the code and name kept, and the refusal next to the code there.
      if (error.form === 'join-link' && error.field === 'code') {
        this.code = this.linkCode
        this.names.join = this.names.link
        this.linkCode = null
        this.$store.commit('session/refused', { ...error, form: 'join' })
        return
      }
      this.$nextTick(() => {
        this.announcement = error.message
        if (error.field) this.$refs[`${error.form}-${error.field}`]?.focus()
      })
    }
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
