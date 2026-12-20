import { openConnection } from '../connection.js'
import { addKey, addRemovals, canKeepSeats, dropKeys, dropRemovals, keepKey, newKey, nextOpening, savedKeys, saveKeys, savedRemovals } from '../seats.js'

// Which field a refusal from the server is about.
const FIELD_FOR_REASON = {
  'name-required': 'name',
  'name-too-long': 'name',
  'name-taken': 'name',
  'name-reserved': 'name',
  'unknown-session': 'code',
  'invalid-counters': 'counters'
}

// Why nothing can be sent, when a player tries to.
const OFFLINE_MESSAGE = 'You are not connected to the game. Try again in a moment.'

// For a player who had a seat in the Session.
const NO_LONGER_SEATED = {
  field: 'name',
  message: 'You no longer have a place in this session. You can join it again as a new player.'
}

// For an Observer the Host removed. The key they had no longer gives them a place.
const REMOVED_FROM_WATCHING = {
  field: 'name',
  message: 'The host removed you from watching this game. You can join it again with a name.'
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
  commit('refused', { form, field: null, message: OFFLINE_MESSAGE })
  return false
}

// A Game as it is shown without the hidden dice, as to everyone but the player who has them.
function withoutHiddenDice ({ dice, faceUp, thrown, ...game }) {
  if (!game.rerolls) return game
  return { ...game, rerolls: game.rerolls.map(({ faces, ...reroll }) => reroll.type === 'open' ? { ...reroll, faces } : reroll) }
}

// Kept outside the state: Vue must not make the socket reactive.
let connection = null
// The number of the form or action that was last sent.
let sentId = null
// The number of this page among those this browser opened. A new one for each Join: the
// player then wants to play here, also if they opened another page since.
let opening = nextOpening()
// The key this page proposes for a seat. The same each time, so that sending a Join again
// cannot give this player a second seat. A new one once that seat was taken away.
let proposedKey = newKey()
// The keys of a Session that the browser keeps after this page was told that it no longer has
// a place: those whose seats were not taken away for good. Kept here as well, for a browser
// that cannot keep them.
let keysWithoutPlace = { code: null, keys: [] }
// The keys of seats in a Session that this page was told were taken away, kept here as well
// for a browser that cannot keep them. Apart from the others: they only let a player the Host
// removed watch a Game and be told why, once they reopen the link or join again.
let removalsHere = { code: null, keys: [] }
// Those this page last sent, which the server forgets once the browser has a place again.
let removalsSent = { code: null, keys: [] }

function removalsFor (code) {
  const keys = [...new Set([...savedRemovals(code), ...(removalsHere.code === code ? removalsHere.keys : [])])]
  removalsSent = { code, keys }
  return keys
}

// The browser has a place in the Session, so its removals no longer let it watch.
function placeTaken (code) {
  if (removalsSent.code !== code) return
  dropRemovals(code, removalsSent.keys)
  if (removalsHere.code === code) removalsHere = { code, keys: removalsHere.keys.filter(key => !removalsSent.keys.includes(key)) }
  removalsSent = { code: null, keys: [] }
}

function sendForm ({ commit }, form, message, joining = null) {
  commit('sent', { form, joining })
  sentId = connection.send(message)
}

function sendJoin (store, form, code, name) {
  // Saved before the answer comes, in case it never does. With the keys that were saved
  // before, the server gives a browser that has a seat in the Session that one.
  const { keys: saved, kept } = addKey(code, proposedKey)
  if (!kept) store.commit('seatsNotKept')
  const keys = [...new Set([...saved, ...(keysWithoutPlace.code === code ? keysWithoutPlace.keys : [])])]
  const removedKeys = removalsFor(code)
  const message = { type: 'join', code, name, key: proposedKey, keys, ...(removedKeys.length && { removedKeys }), opening }
  sendForm(store, form, message, { code, name, keys })
}

export default {
  namespaced: true,
  state: () => ({
    // The code in the link this page was opened with, while it leads to a Session.
    linkCode: codeFromLink(),
    // The code for the link in the address bar, so that reloading opens the Session again,
    // whichever screen is showing.
    addressCode: codeFromLink(),
    // True until the server has said what the link leads to.
    opening: codeFromLink() !== null,
    // The Session as the server last sent it, or null before joining.
    session: null,
    // Its players as the server sent them the time before, or null.
    playersBefore: null,
    // This device's place in play order, or null for an Observer.
    you: null,
    // For an Observer: { place } among the Observers, and `removed` if the Host removed them
    // since "Play again" (from this Game or the waiting list before it), with `dropped` if the
    // Game dropped them for being away. Otherwise null.
    watching: null,
    // True for a player who joined a Game that was over after the Host removed them from it,
    // and `dropped` too if the Game dropped them for being away. `unwatched` for one the Host
    // removed from watching it while they were away, who joined again before hearing of it.
    removed: false,
    dropped: false,
    unwatched: false,
    // What gets this device its seat back, the latest first. Read once: a key that another
    // tab saves later is for a seat of that tab.
    keys: savedKeys(codeFromLink()),
    // False if this browser cannot keep the key of a seat: found when the page opens, or
    // when saving a key fails. The player can still join, but closing or reloading the page
    // then loses the seat.
    keepsSeats: canKeepSeats(),
    // The form that was last sent, so a refusal is shown next to it.
    form: null,
    // True while the server has not answered the last form. Only one form is
    // sent at a time, so each answer belongs to `form`.
    pending: false,
    // The Join this player last sent: its code and name, and the keys that can give them a
    // seat there. null if the last form was another.
    joining: null,
    // That Join, while the connection was lost before the server answered. The player may
    // have a seat there.
    lostJoin: null,
    // The players and Observers the Host asked to remove, until the server answers: { id, name },
    // with the number of the message, and `observer` for an Observer. Apart from the forms, so
    // that the Host can act meanwhile.
    removing: [],
    // Why a player or Observer was not removed: { name, message, observer }.
    removeError: null,
    // A refusal: { form, field, message }. field is null when it is about the whole form.
    error: null,
    // Why there is no connection: 'lost' while connecting again, 'replaced' once another
    // tab or window has the seat. Otherwise null.
    offline: null
  }),
  mutations: {
    sent (state, { form, joining }) {
      state.form = form
      state.joining = joining
      // Before the answer comes: the player may have a seat by then, and reload.
      if (joining) state.addressCode = joining.code
      state.pending = true
      state.error = null
      state.removeError = null
    },
    removeSent (state, removal) {
      state.removing.push(removal)
      state.removeError = null
    },
    // `message` says why the server refused, if it did.
    removeAnswered (state, { id, name, message, observer = false }) {
      state.removing = state.removing.filter(removal => removal.id !== id)
      if (message) state.removeError = { name, message, observer }
    },
    session (state, { session, you, watching = null, removed = false, dropped = false, unwatched = false, key, answered }) {
      state.opening = false
      state.playersBefore = state.session?.players ?? null
      state.session = session
      state.addressCode = session.code
      state.you = you
      state.watching = watching
      state.removed = removed
      state.dropped = dropped
      state.unwatched = unwatched
      state.keys = [key]
      // The reason holds only while that player is there. A removed player's name can be
      // that of a player seated since. An Observer the Host could not remove is no longer one.
      if (state.removeError?.observer) {
        if (!session.observers?.some(({ name }) => name === state.removeError.name)) state.removeError = null
      } else {
        const kept = session.players.find(({ name, removed }) => name === state.removeError?.name && !removed)
        if (!kept || kept.disconnected) state.removeError = null
      }
      // Others can change the Session while this player's form or action is in flight.
      if (state.pending && !answered) return
      state.pending = false
      state.error = null
    },
    refused (state, { form, field, message }) {
      // The server refused a code typed on the front page, so that page stays.
      if (state.pending && state.joining && form === 'join') state.addressCode = null
      state.pending = false
      state.error = { form, field, message }
    },
    // The link leads to a Session in which this device has no seat, or to none at all.
    // `error` says so to a player who could expect otherwise.
    seatless (state, { code, error }) {
      state.opening = false
      state.pending = false
      state.linkCode = code
      state.session = null
      state.you = null
      state.watching = null
      state.removed = false
      state.dropped = false
      state.unwatched = false
      state.keys = []
      if (error) state.error = { form: 'join-link', ...error }
    },
    seatsNotKept (state) {
      state.keepsSeats = false
    },
    // The front page takes over from the form for the link.
    linkDropped (state) {
      state.linkCode = null
      state.error = { ...state.error, form: 'join' }
    },
    connected (state) {
      state.offline = null
      state.lostJoin = null
      if (state.error?.message === OFFLINE_MESSAGE) state.error = null
      if (state.removeError?.message === OFFLINE_MESSAGE) state.removeError = null
    },
    disconnected (state) {
      state.offline = 'lost'
      // The dice can become another player's without this page hearing of it: the next
      // player Accepts, perhaps after this player went on in another tab. So they are
      // shown again only when the server sends them again.
      const { session } = state
      if (session?.game) state.session = { ...session, game: withoutHiddenDice(session.game) }
      if (state.removing.length) {
        const [{ name, observer = false }] = state.removing
        state.removeError = { name, message: OFFLINE_MESSAGE, observer }
      }
      state.removing = []
      // The answer to a form that was sent will not come any more.
      if (!state.pending) return
      state.pending = false
      state.lostJoin = state.joining
      state.error = { form: state.form, field: null, message: OFFLINE_MESSAGE }
    },
    // Another tab has the seat, so nothing of it stays here, least of all hidden dice.
    replaced (state) {
      state.offline = 'replaced'
      state.session = null
      state.you = null
      state.watching = null
      state.removed = false
      state.dropped = false
      state.unwatched = false
    }
  },
  actions: {
    connect (store) {
      const { commit, state } = store
      const code = () => state.session?.code ?? state.lostJoin?.code ?? state.linkCode
      connection = openConnection({
        // Finds out what the link leads to, and gets this browser's seat back if it has one,
        // or whether a Join that got no answer gave it one.
        greeting () {
          if (!code()) return null
          // With a Join that got no answer, also the keys saved since: another tab may have
          // got the seat with one of them, which the Host may have taken away since. That
          // Join is sent again only if none of them had a seat that was taken away. Those of
          // seats that this browser was told were taken away are apart.
          const { lostJoin } = state
          const keys = lostJoin ? [...new Set([...lostJoin.keys, ...savedKeys(lostJoin.code)])] : state.keys
          const removedKeys = removalsFor(code())
          return { type: 'open', code: code(), keys, ...(removedKeys.length && { removedKeys }), opening }
        },
        onMessage (message) {
          // Only now, as the first message answers the greeting: until then, what the
          // screen shows may be out of date.
          const { lostJoin } = state
          if (state.offline) commit('connected')
          const removal = state.removing.find(({ id }) => id === message.answers)
          if (removal) {
            const refused = message.type === 'error'
            commit('removeAnswered', { ...removal, message: refused && message.message })
            if (refused) return
          }
          if (message.type === 'session') {
            keysWithoutPlace = { code: null, keys: [] }
            // A place by the key of a removed seat: another tab may have dropped it from the
            // saved keys, though this page still has it. The keys saved now stay: this answer
            // may have been held up while a newer tab saved the key of a seat it got since.
            const wasRemoved = removalsSent.code === message.session.code && removalsSent.keys.includes(message.key)
            placeTaken(message.session.code)
            if (wasRemoved) {
              if (!keepKey(message.session.code, message.key)) commit('seatsNotKept')
            } else if (state.keys.length !== 1 || message.key !== state.keys[0]) {
              if (!saveKeys(message.session.code, [message.key])) commit('seatsNotKept')
            }
            commit('session', { ...message, answered: message.answers === sentId })
          } else if (message.type === 'replaced') {
            connection.stop()
            commit('replaced')
          } else if (message.type === 'invited' && message.removed) {
            // Not even a Join that got no answer is sent again: it may have given the player
            // a seat, which was then taken away.
            proposedKey = newKey()
            // The answer can also be to that Join, sent again by this page before it knew.
            const joining = lostJoin ?? (state.pending ? state.joining : null)
            // The keys whose seats were taken away are put apart, so that joining again on
            // purpose is not taken for that Join if its answer is lost too. The others stay:
            // another tab may have got a seat with one of them while this answer was on its way.
            const seatlessIn = joining?.code ?? code()
            const takenAway = message.takenAway ?? []
            dropKeys(seatlessIn, takenAway)
            addRemovals(seatlessIn, takenAway)
            const removedBefore = removalsHere.code === seatlessIn ? removalsHere.keys : []
            removalsHere = { code: seatlessIn, keys: [...new Set([...takenAway, ...removedBefore])] }
            const before = keysWithoutPlace.code === seatlessIn ? keysWithoutPlace.keys : []
            const keys = [...new Set([...(joining?.keys ?? state.keys), ...before])]
            keysWithoutPlace = { code: seatlessIn, keys: keys.filter(key => !takenAway.includes(key)) }
            commit('seatless', { code: seatlessIn, error: message.watched ? REMOVED_FROM_WATCHING : NO_LONGER_SEATED })
          } else if (lostJoin && message.type === 'invited') {
            // The Join gave no seat yet, but may still arrive on the earlier connection. The
            // player would then have a seat without knowing, so ask for it here. As the same
            // page as before: a tab that the player joined in since keeps the seat.
            sendJoin(store, state.form, lostJoin.code, lostJoin.name)
          } else if (lostJoin && message.type === 'error') {
            // There is no such Session. The form for the Join is still there.
            dropKeys(lostJoin.code, [proposedKey])
            commit('refused', { form: state.form, field: 'code', message: message.message })
          } else if (message.type === 'invited') {
            // Keeps the keys: one may be for a Join of another tab that is on its way.
            commit('seatless', {
              code: code(),
              error: message.watched ? REMOVED_FROM_WATCHING : (state.keys.length > 0 || message.wasRemoved) && NO_LONGER_SEATED
            })
          } else if (message.reason === 'session-ended') {
            commit('seatless', { code: code(), error: { field: 'code', message: message.message } })
          } else if (message.type === 'error') {
            if (state.pending && state.joining) dropKeys(state.joining.code, [proposedKey])
            commit('refused', { form: state.form, field: FIELD_FOR_REASON[message.reason] ?? null, message: message.message })
          }
        },
        onLost () {
          commit('disconnected')
        }
      })
    },
    // Checks that are quicker in the browser; the server checks everything again.
    create (store, { form, name }) {
      const { commit } = store
      if (!canSend(store, form)) return
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      sendForm(store, form, { type: 'create', name, opening })
    },
    join (store, { form, code, name }) {
      const { commit } = store
      if (!canSend(store, form)) return
      if (code.trim() === '') return commit('refused', { form, field: 'code', message: 'Type the session code.' })
      if (name.trim() === '') return commit('refused', { form, field: 'name', message: 'Type a name.' })
      opening = nextOpening()
      sendJoin(store, form, code.trim().toUpperCase(), name)
    },
    start (store, counters) {
      if (!canSend(store, 'start')) return
      sendForm(store, 'start', { type: 'start', counters })
    },
    // The Host removes a disconnected player, in the waiting list or during a Game.
    remove ({ commit, state }, name) {
      if (state.offline) return commit('removeAnswered', { name, message: OFFLINE_MESSAGE })
      if (state.removing.some(removal => removal.name === name && !removal.observer)) return
      commit('removeSent', { id: connection.send({ type: 'remove', name }), name })
    },
    // The Host removes an Observer, connected or not, during a Game.
    removeObserver ({ commit, state }, name) {
      if (state.offline) return commit('removeAnswered', { name, message: OFFLINE_MESSAGE, observer: true })
      if (state.removing.some(removal => removal.name === name && removal.observer)) return
      commit('removeSent', { id: connection.send({ type: 'remove-observer', name }), name, observer: true })
    },
    // What this player does in a Game: what their Turn asks for or, for the Host, play again.
    play (store, message) {
      if (!canSend(store, 'turn')) return
      sendForm(store, 'turn', message)
    }
  }
}
