import { openConnection } from '../connection.js'
import { forgetKey, saveKey, savedKey } from '../seats.js'

// Which field a refusal from the server is about.
const FIELD_FOR_REASON = {
  'name-required': 'name',
  'name-too-long': 'name',
  'name-taken': 'name',
  'unknown-session': 'code',
  'invalid-counters': 'counters'
}

// Why nothing can be sent, when a player tries to.
const OFFLINE_MESSAGES = {
  lost: 'You are not connected to the game. Try again in a moment.',
  replaced: 'You opened this session in another tab or window. Reload this page to play here instead.'
}

// A Session link carries its code: /?code=ABCDE. Anything else in the link is
// ignored, so the front page is shown instead.
function codeFromLink () {
  const code = new URLSearchParams(location.search).get('code')?.trim().toUpperCase()
  return /^[A-Z]{5}$/.test(code) ? code : null
}

// Whether a form can be sent now. Explains it next to the form if there is no connection.
function canSend ({ commit, state }, form) {
  if (state.pending) return false
  if (!state.offline) return true
  commit('refused', { form, field: null, message: OFFLINE_MESSAGES[state.offline] })
  return false
}

// Kept outside the state: Vue must not make the socket reactive.
let connection = null

export default {
  namespaced: true,
  state: () => ({
    // The code in the link this page was opened with, while it leads to a Session.
    linkCode: codeFromLink(),
    // True until the server has said what the link leads to.
    opening: codeFromLink() !== null,
    // The Session as the server last sent it, or null before joining.
    session: null,
    // This device's place in play order.
    you: null,
    // What gets this device its seat back after a lost connection.
    key: null,
    // Which opening of the link this is. A tab opened later has a higher one, and the seat.
    claim: null,
    // The form that was last sent, so a refusal is shown next to it.
    form: null,
    // True while the server has not answered the last form. Only one form is
    // sent at a time, so each answer belongs to `form`.
    pending: false,
    // A refusal: { form, field, message }. field is null when it is about the whole form.
    error: null,
    // Why there is no connection: 'lost' while connecting again, 'replaced' once another
    // tab or window has the seat. Otherwise null.
    offline: null
  }),
  mutations: {
    sent (state, form) {
      state.form = form
      state.pending = true
      state.error = null
    },
    session (state, { session, you, key, claim }) {
      state.opening = false
      state.session = session
      state.you = you
      state.key = key
      state.claim = claim
      // Another player can join while the Host's start request is in flight.
      if (state.pending && state.form === 'start' && !session.game) return
      state.pending = false
      state.error = null
    },
    refused (state, { form, field, message }) {
      state.pending = false
      state.error = { form, field, message }
    },
    // The link leads to a Session in which this device has no seat, or to none at all.
    // `error` says so to a player who could expect otherwise.
    seatless (state, { code, error }) {
      state.opening = false
      state.linkCode = code
      state.session = null
      state.you = null
      state.key = null
      state.claim = null
      if (error) state.error = { form: 'join-link', ...error }
    },
    // The front page takes over from the form for the link.
    linkDropped (state) {
      state.linkCode = null
      state.error = { ...state.error, form: 'join' }
    },
    connected (state) {
      state.offline = null
    },
    disconnected (state, reason) {
      state.offline = reason
      // The answer to a form that was sent will not come any more.
      if (!state.pending) return
      state.pending = false
      state.error = { form: state.form, field: null, message: OFFLINE_MESSAGES[reason] }
    }
  },
  actions: {
    connect ({ commit, state }) {
      const code = () => state.session?.code ?? state.linkCode
      // The key this page last asked for its seat with.
      let sentKey = null
      connection = openConnection({
        // Finds out what the link leads to, and gets this browser's seat back if it has one.
        greeting () {
          if (!code()) return null
          sentKey = state.key ?? savedKey(code())
          return { type: 'open', code: code(), key: sentKey ?? undefined, claim: state.claim ?? undefined }
        },
        onMessage (message) {
          // Only now: until the server answers, what the screen shows may be out of date.
          if (state.offline) commit('connected')
          if (message.type === 'session') {
            if (message.key !== state.key) saveKey(message.session.code, message.key)
            commit('session', message)
          } else if (message.type === 'invited') {
            forgetKey(code(), sentKey)
            commit('seatless', {
              code: code(),
              error: sentKey !== null && { field: 'name', message: 'You no longer have a place in this session. Type a name to join again.' }
            })
          } else if (message.type === 'replaced') {
            connection.stop()
            commit('disconnected', 'replaced')
          } else if (message.reason === 'session-ended') {
            forgetKey(code(), sentKey)
            commit('seatless', { code: code(), error: { field: 'code', message: message.message } })
          } else if (message.type === 'error') {
            commit('refused', { form: state.form, field: FIELD_FOR_REASON[message.reason] ?? null, message: message.message })
          }
        },
        onLost () {
          commit('disconnected', 'lost')
        }
      })
    },
    // Checks that are quicker in the browser; the server checks everything again.
    create (store, { form, name }) {
      const { commit } = store
      if (!canSend(store, form)) return
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      commit('sent', form)
      connection.send({ type: 'create', name })
    },
    join (store, { form, code, name }) {
      const { commit } = store
      if (!canSend(store, form)) return
      if (code.trim() === '') return commit('refused', { form, field: 'code', message: 'Type the session code.' })
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      commit('sent', form)
      connection.send({ type: 'join', code, name })
    },
    start (store, counters) {
      if (!canSend(store, 'start')) return
      store.commit('sent', 'start')
      connection.send({ type: 'start', counters })
    },
    // What this player does in a Game: what their Turn asks for or, for the Host, play again.
    play (store, message) {
      if (!canSend(store, 'turn')) return
      store.commit('sent', 'turn')
      connection.send(message)
    }
  }
}
