<template>
  <main>
    <h1>Liar's Dice</h1>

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
        <p v-if="formError('join-link')" class="form-error" role="alert">{{ formError('join-link') }}</p>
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
          <p v-if="formError('create')" class="form-error" role="alert">{{ formError('create') }}</p>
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
          <p v-if="formError('join')" class="form-error" role="alert">{{ formError('join') }}</p>
          <button type="submit">Join session</button>
        </form>
      </section>
    </template>
  </main>
</template>

<script>
import TextField from './TextField.vue'

export default {
  name: 'FrontPage',
  components: { TextField },
  data () {
    return {
      // A Session link carries its code: /?code=ABCDE
      linkCode: new URLSearchParams(location.search).get('code')?.trim().toUpperCase() || null,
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
    // Move to the field a refusal is about, so it is read out with its message.
    error (error) {
      if (error?.field) this.$nextTick(() => this.$refs[`${error.form}-${error.field}`]?.focus())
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
