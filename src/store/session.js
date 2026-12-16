import { openConnection } from '../connection.js'

// Which field a refusal from the server is about.
const FIELD_FOR_REASON = {
  'name-required': 'name',
  'name-too-long': 'name',
  'name-taken': 'name',
  'unknown-session': 'code',
  'invalid-counters': 'counters'
}

// Kept outside the state: Vue must not make the socket reactive.
let connection = null

export default {
  namespaced: true,
  state: () => ({
    // The Session as the server last sent it, or null before joining.
    session: null,
    // This device's place in play order.
    you: null,
    // The form that was last sent, so a refusal is shown next to it.
    form: null,
    // True while the server has not answered the last form. Only one form is
    // sent at a time, so each answer belongs to `form`.
    pending: false,
    // A refusal: { form, field, message }. field is null when it is about the whole form.
    error: null,
    connectionLost: false
  }),
  mutations: {
    sent (state, form) {
      state.form = form
      state.pending = true
      state.error = null
    },
    session (state, { session, you }) {
      state.session = session
      state.you = you
      // Another player can join while the Host's start request is in flight.
      if (state.pending && state.form === 'start' && !session.game) return
      state.pending = false
      state.error = null
    },
    refused (state, { form, field, message }) {
      state.pending = false
      state.error = { form, field, message }
    },
    connectionLost (state) {
      state.connectionLost = true
    }
  },
  actions: {
    connect ({ commit, state }) {
      connection = openConnection({
        onMessage (message) {
          if (message.type === 'session') {
            commit('session', message)
          } else if (message.type === 'error') {
            commit('refused', { form: state.form, field: FIELD_FOR_REASON[message.reason] ?? null, message: message.message })
          }
        },
        onClose () {
          commit('connectionLost')
        }
      })
    },
    // Checks that are quicker in the browser; the server checks everything again.
    create ({ commit, state }, { form, name }) {
      if (state.pending) return
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      commit('sent', form)
      connection.send({ type: 'create', name })
    },
    join ({ commit, state }, { form, code, name }) {
      if (state.pending) return
      if (code.trim() === '') return commit('refused', { form, field: 'code', message: 'Type the session code.' })
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      commit('sent', form)
      connection.send({ type: 'join', code, name })
    },
    start ({ commit, state }, counters) {
      if (state.pending) return
      commit('sent', 'start')
      connection.send({ type: 'start', counters })
    },
    // What this player does in a Game: what their Turn asks for or, for the Host, play again.
    play ({ commit, state }, message) {
      if (state.pending) return
      commit('sent', 'turn')
      connection.send(message)
    }
  }
}
