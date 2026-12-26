import { randomBytes, randomInt } from 'node:crypto'
import { caseFold } from 'unicode-case-folding'
import { createGame } from './game.mjs'

// Letters only, without I and O, so a code is easy to read out and type.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 5
// Players, including those who are out, and Observers together.
const MAX_PEOPLE = 8
const MAX_NAME_LENGTH = 20
// How long a Session lasts with nobody connected.
const ABANDONED_AFTER = 60 * 60 * 1000
// A player who is away when this many Rounds are complete, counting the one in which they
// went, is dropped from the Game: the Round they went away in and the whole Round after it.
const AWAY_ROUNDS = 2

// What a seated device can send during a Game, with the fields each message has.
const GAME_MESSAGES = {
  roll: ['type'],
  announce: ['type', 'hand', 'faces', 'kickers'],
  accept: ['type'],
  'open-roll': ['type', 'die'],
  'hidden-roll': ['type', 'dice'],
  challenge: ['type']
}

// A key is 16 random bytes as base64url.
const KEY = /^[\w-]{22}$/
const newKey = () => randomBytes(16).toString('base64url')

// A player as they join a Session. Only their own device knows the key, which gives
// them their seat back on another connection. A browser numbers its pages in the order
// they were opened or last joined: `opening` is the number of the one that has the seat.
// `request` is the number of the message with which that page last got it.
function newPlayer (name, device, { key = newKey(), opening }, request) {
  return { name, device, opening: Number.isSafeInteger(opening) ? opening : 0, request, key, gamesWon: 0 }
}

// Someone who joins: they watch a Game in progress, as a player who is out does, and have a
// key in the same way. `wasRemoved` if the Host removed them since "Play again", and
// `wasDropped` too if they were dropped for being away.
function newObserver (name, device, { key = newKey(), opening }, request, wasRemoved = false, wasDropped = false) {
  return { ...newPlayer(name, device, { key, opening }, request), wasRemoved, wasDropped }
}

// What a device that joins again is told, if the Host removed it from watching while it was
// away and it has not heard of it, when it cannot watch.
const REMOVED_FROM_WATCHING_WHILE_AWAY = 'The host removed you from watching this game while you were away.'

// Why someone was removed since "Play again", as their device is told. `wasUnwatched` if the
// Host removed them from watching while they were away, and they joined again before their
// browser heard of it.
const removalOf = ({ wasRemoved, wasDropped, wasUnwatched }) => wasRemoved
  ? { removed: true, ...(wasDropped && { dropped: true }) }
  : wasUnwatched ? { unwatched: true } : {}

// Forgets why someone was removed: that no longer holds.
function forgetRemoval (person) {
  delete person.wasRemoved
  delete person.wasDropped
  delete person.wasUnwatched
}

function hasOnly (message, fields) {
  return Object.keys(message).every(key => fields.includes(key))
}

// The keys a browser has for a Session, the latest first.
function areKeys (keys) {
  return Array.isArray(keys) && keys.every(key => typeof key === 'string')
}

// `removedKeys` are the keys of seats that a browser was told the Host took away, kept apart
// from its other keys until it has a place in the Session again.
function isOpenRequest ({ code, keys, removedKeys = [], opening }) {
  return typeof code === 'string' && areKeys(keys) && areKeys(removedKeys) && Number.isSafeInteger(opening)
}

// A browser proposes the key of its seat, so that it has the key even if the answer is
// lost. `keys` are those it already has. A Join without a proposed key comes from a browser
// with no keys at all, and its `opening`, if any, is a number like any other.
function isJoinRequest ({ code, name, key, keys = [], removedKeys = [], opening }) {
  if (typeof code !== 'string' || typeof name !== 'string' || !areKeys(keys) || !areKeys(removedKeys)) return false
  if (key === undefined) return keys.length === 0 && removedKeys.length === 0 && (opening === undefined || Number.isSafeInteger(opening))
  return typeof key === 'string' && KEY.test(key) && Number.isSafeInteger(opening)
}

// Names are already trimmed. Normalize compatibility forms such as full-width
// letters and use Unicode's locale-independent case folding for comparison.
function sameNameKey (name) {
  return caseFold(name.normalize('NFKC')).normalize('NFKC')
}

// Each screen calls its own player "You", so no other player may be called that.
const RESERVED_NAME = sameNameKey('You')

// All Sessions, held in memory only.
export function createSessions (rollDie = () => randomInt(1, 7)) {
  const sessions = new Map()
  // The Session each seated device belongs to.
  const seated = new WeakMap()

  function newCode () {
    let code
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    } while (sessions.has(code))
    return code
  }

  // Everyone who has a place in the Session: its players, then its Observers.
  const everyone = ({ players, observers }) => [...players, ...observers]

  // How many places are taken. A removed player has none.
  const placesTaken = ({ players, observers }) => players.filter(player => !player.removed).length + observers.length

  // A Game that has no winner yet. Once it has one, those who join are players of the next.
  const inPlay = ({ game }) => Boolean(game) && game.winner() === null

  // A player's Counters in the Game, or that they joined once it was over and are in the
  // next one.
  function inGame (game, index) {
    if (!game) return {}
    if (index >= game.seats()) return { nextGame: true }
    const seatedWith = game.seatedWith(index)
    return { counters: game.counters(index), ...(seatedWith !== undefined && { seatedWith }) }
  }

  // The Session as one player may see it. `you` is null for an Observer: no player's
  // place, so not that of the player who holds the dice.
  function viewFor (session, you) {
    return {
      code: session.code,
      players: session.players.map((player, index) => ({
        name: player.name,
        host: player === session.host,
        gamesWon: player.gamesWon,
        ...(player.removed ? { removed: true, ...(player.dropped && { dropped: true }) } : !player.device.connected && { disconnected: true }),
        ...inGame(session.game, index)
      })),
      ...(session.observers.length && {
        observers: session.observers.map(({ name, device }) => ({ name, ...(!device.connected && { disconnected: true }) }))
      }),
      ...(session.game && { startingCounters: session.startingCounters, game: session.game.viewFor(you ?? -1) })
    }
  }

  function refuse (device, reason, message) {
    device.send({ type: 'error', reason, message })
  }

  function refuseSecondSeat (device) {
    refuse(device, 'already-joined', 'You are already in a session. Open the front page to start another.')
  }

  function nameAllowed (device, name) {
    if (name === '') {
      refuse(device, 'name-required', 'Type a name.')
      return false
    }
    if ([...name].length > MAX_NAME_LENGTH) {
      refuse(device, 'name-too-long', `Use a name of ${MAX_NAME_LENGTH} characters or fewer.`)
      return false
    }
    if (sameNameKey(name) === RESERVED_NAME) {
      refuse(device, 'name-reserved', 'The name You is reserved, as the game calls each player You on their own screen. Choose another name.')
      return false
    }
    return true
  }

  // Who in the Session already has this name. A removed player no longer does.
  function nameInUse (session, name) {
    const nameKey = sameNameKey(name)
    return everyone(session).find(person => person.key !== null && sameNameKey(person.name) === nameKey)
  }

  // Refuses a newcomer for whom there is no place, or whose name is in use.
  // `why` comes first in a refusal: what the device has not been told yet.
  function placeFor (device, session, name, why = '') {
    if (placesTaken(session) >= MAX_PEOPLE) {
      const counting = session.observers.length ? 'people, counting those watching' : 'players'
      refuse(device, 'session-full', `${why}This session already has eight ${counting}.`)
      return false
    }
    const sameName = nameInUse(session, name)
    if (sameName) {
      refuse(device, 'name-taken', `${why}Someone in this session is already called ${sameName.name}. Choose another name.`)
      return false
    }
    return true
  }

  // The player or Observer with the first of these keys that has a place, or undefined.
  function personWithKey (session, keys) {
    for (const key of keys) {
      const person = everyone(session).find(person => person.key === key)
      if (person) return person
    }
  }

  // The first of these keys whose seat the Host took away since "Play again", while a Game
  // is in progress.
  function removedKey (session, keys) {
    return session.game && keys.find(key => session.removals.has(key))
  }

  // Once a browser has a place again, a removal it showed no longer lets it watch: another
  // of its pages that still has that key must not get a second place with it.
  function retireRemovals (session, keys) {
    keys.forEach(key => session.removals.delete(key))
  }

  // A browser that has a place again with a page of number `opening` has left the seats of
  // the keys it showed behind it: a Join of an earlier page that carries one of them, held up
  // on the way, must not give that browser a second place.
  function outdateKeys (session, keys, opening) {
    if (!Number.isSafeInteger(opening)) return
    keys.forEach(key => {
      if (session.oldKeys.get(key) < opening) session.oldKeys.set(key, opening)
    })
  }

  // Takes the seat of a player away for good. Its key is kept, so that a page of theirs
  // that comes back is told, with the number of the page that last had the seat.
  function endSeat (session, player) {
    session.oldKeys.set(player.key, player.opening)
    player.key = null
  }

  // Tells a device that it has no seat, and which of its keys had one. A page sends a Join
  // that got no answer again only if it is not told so, after it opened the Session with
  // every key that Join had and the browser has since. Whatever seat the Join gave was one
  // of those keys, so a removed player does not get another seat by it. The page puts only
  // those keys apart, with its `removedKeys`: no seat is ever given with them again, while
  // another tab may have got a seat with one of the others since.
  // `watched` tells it that the Host removed it from watching a Game, by one of those keys or
  // of its `removedKeys`, which it keeps until it has a place again.
  // `wasRemoved` tells a page that still has the key of a seat the Host took away since
  // "Play again", during a Game, that it cannot watch yet: its name was taken or there is no
  // place. Joining with a free name lets that player watch the Game and be told why.
  function invite (device, session, keys, removedKeys = []) {
    const takenAway = [...new Set(keys)].filter(key => session.oldKeys.has(key))
    device.send({
      type: 'invited',
      ...(takenAway.length && { removed: true, takenAway }),
      ...([...keys, ...removedKeys].some(key => session.unwatched.has(key)) && { watched: true }),
      ...(removedKey(session, removedKeys) && { wasRemoved: true })
    })
  }

  // A player gets the Session as they may see it, and is told which player they are, and,
  // if they joined once the Game was over, whether the Host had removed them from it. An
  // Observer is told which of them they are, and why they watch if they were removed.
  function sendTo (session, person) {
    const { device, key } = person
    const you = session.players.indexOf(person)
    if (you !== -1) {
      return device.send({ type: 'session', session: viewFor(session, you), you, key, ...removalOf(person) })
    }
    const watching = { place: session.observers.indexOf(person), ...removalOf(person) }
    device.send({ type: 'session', session: viewFor(session, null), you: null, watching, key })
  }

  // The players in play order: during a Game, its play order, then those who joined once it
  // was over, in the order they came.
  function inPlayOrder ({ players, game }) {
    if (!game) return players
    return [...game.order().map(index => players[index]), ...players.slice(game.seats())]
  }

  // A Host who is not connected passes the role to the next connected player in play order.
  function passOnHost (session) {
    const { host } = session
    const players = inPlayOrder(session)
    const place = players.indexOf(host)
    const inOrder = [...players.slice(place), ...players.slice(0, place)]
    return inOrder.find(player => player.device.connected) ?? host
  }

  // Notes in which Round each player of a Game in progress went away, until they are back.
  function noteWhoIsAway (session) {
    for (const player of session.players) {
      if (inPlay(session) && !player.removed && !player.device.connected) {
        player.awayFrom ??= session.game.round()
      } else {
        delete player.awayFrom
      }
    }
  }

  // The players who have been away for too long, by place, when a Round is complete.
  function awayTooLong ({ players, game }) {
    return players.flatMap((player, place) =>
      player.awayFrom !== undefined && game.round() - player.awayFrom >= AWAY_ROUNDS ? [place] : []
    )
  }

  // After every change to the Session or to who is connected.
  function update (session) {
    noteWhoIsAway(session)
    session.host = passOnHost(session)
    clearTimeout(session.ending)
    const connected = everyone(session).filter(person => person.device.connected)
    if (connected.length) {
      connected.forEach(person => sendTo(session, person))
    } else {
      session.ending = setTimeout(() => sessions.delete(session.code), ABANDONED_AFTER)
      // Does not keep a server that is stopping.
      session.ending.unref()
    }
  }

  function create (device, message, request) {
    const name = message.name.trim()
    if (!nameAllowed(device, name)) return
    const player = newPlayer(name, device, { opening: message.opening }, request)
    // `oldKeys` are the keys of seats taken away for good, each with the number of the page
    // that last had it. `removals` are the names of the players the Host removed since
    // "Play again", in the waiting list or the Game, by the key of the seat each had. `drops`
    // are the keys of those the Game dropped for being away since then: what a removal says
    // is read from it only for a key in `removals`. `unwatched` are the keys of the Observers
    // the Host removed since "Play again": not a seat they get back to watch with.
    const session = {
      code: newCode(),
      players: [player],
      observers: [],
      host: player,
      oldKeys: new Map(),
      removals: new Map(),
      drops: new Set(),
      unwatched: new Set()
    }
    sessions.set(session.code, session)
    seated.set(device, session)
    update(session)
  }

  function join (device, message, request) {
    const code = message.code.trim().toUpperCase()
    const name = message.name.trim()
    if (!nameAllowed(device, name)) return
    const session = sessions.get(code)
    if (!session) {
      return refuse(device, 'unknown-session', `There is no session with the code ${code}. Check the code and try again.`)
    }
    const keys = [message.key, ...message.keys ?? []]
    const removedKeys = message.removedKeys ?? []
    const allKeys = [...keys, ...removedKeys]
    // The same request again, as its answer was lost, or a browser that has a seat already.
    // That player keeps the name they first joined with.
    const person = personWithKey(session, allKeys)
    if (person) return takeSeat(device, session, person, message.opening, request, allKeys)
    // A browser that had a seat which the Host took away since "Play again" watches the Game, and is
    // told why.
    const removed = removedKey(session, allKeys)
    if (removed) {
      if (!placeFor(device, session, name)) return
      retireRemovals(session, allKeys)
      return watchAfterRemoval(device, session, name, removed, message.opening, request)
    }
    // Joining again on purpose gives a new seat, also from a browser that kept the key of
    // one that was taken away.
    if (session.oldKeys.has(message.key)) return invite(device, session, keys, removedKeys)
    // A Join held up since a page of this browser, this one or a later one, had a seat that
    // is gone now. That browser no longer has the key the Join proposed, so it could not use
    // the place it would give. A Join on purpose comes from a later page.
    if (session.game && allKeys.some(key => session.oldKeys.get(key) >= message.opening)) {
      return invite(device, session, keys, removedKeys)
    }
    // A browser that was told the Host removed it from watching keeps that key apart, among
    // its `removedKeys`. One that still has it among the keys of seats was never told.
    const unwatched = keys.some(key => session.unwatched.has(key))
    if (!placeFor(device, session, name, unwatched ? `${REMOVED_FROM_WATCHING_WHILE_AWAY} ` : '')) return
    retireRemovals(session, allKeys)
    outdateKeys(session, allKeys, message.opening)
    sitDown(device, session, { ...newObserver(name, device, message, request), ...(unwatched && { wasUnwatched: true }) })
  }

  // Someone watches the Game in progress from this device, or else joins the waiting list,
  // also that of the next Game once this one has a winner.
  function sitDown (device, session, person) {
    if (inPlay(session)) {
      session.observers.push(person)
    } else {
      session.players.push(person)
    }
    seated.set(device, session)
    update(session)
  }

  // A player whom the Host removed since "Play again" watches the Game, or is in the next
  // one if it is over. They keep the key of the seat they had: their browser may have no
  // other, as when it got that seat back on another connection while a Join of it was held
  // up. It keeps that key, among its `removedKeys`, until it has a place again.
  function watchAfterRemoval (device, session, name, key, opening, request) {
    const dropped = session.drops.has(key)
    session.oldKeys.delete(key)
    session.drops.delete(key)
    sitDown(device, session, newObserver(name, device, { key, opening }, request, true, dropped))
  }

  // A device opens the link of a Session: back to its seat, or else free to join.
  function open (device, message, request) {
    const code = message.code.trim().toUpperCase()
    const session = sessions.get(code)
    if (!session) {
      return refuse(device, 'session-ended', `Session ${code} has ended or does not exist. Start a new session, or check the code.`)
    }
    const { keys, removedKeys = [] } = message
    const allKeys = [...keys, ...removedKeys]
    const person = personWithKey(session, allKeys)
    if (person) return takeSeat(device, session, person, message.opening, request, allKeys)
    // A player whom the Host removed since "Play again" watches the Game under the name
    // they had, with the key of that seat, if there is a place and nobody took the name.
    const removed = removedKey(session, allKeys)
    const name = removed && session.removals.get(removed)
    if (!removed || placesTaken(session) >= MAX_PEOPLE || nameInUse(session, name)) {
      return invite(device, session, keys, allKeys)
    }
    if (seated.has(device)) return refuseSecondSeat(device)
    retireRemovals(session, allKeys)
    watchAfterRemoval(device, session, name, removed, message.opening, request)
  }

  // Gives the device of a player or Observer who has shown the key their place. `keys` are
  // all those that device showed.
  function takeSeat (device, session, person, opening, request, keys) {
    if (person.device === device) {
      retireRemovals(session, keys)
      return sendTo(session, person)
    }
    if (seated.has(device)) return refuseSecondSeat(device)
    // An earlier page that connects again by itself leaves the seat to the latest.
    if (opening < person.opening) return device.send({ type: 'replaced' })
    // Held up on an earlier connection of the page that has the seat, which gave that
    // connection up and needs no answer there.
    if (opening === person.opening && request < person.request) return
    retireRemovals(session, keys)
    // They have left the device before, even if the server has not noticed yet that
    // its connection is lost, or it is another tab. So a Host passes the role on.
    const before = person.device
    before.send({ type: 'replaced' })
    before.close()
    leave(before)
    Object.assign(person, { device, opening, request })
    seated.set(device, session)
    update(session)
  }

  // Takes note, once, that a device is no longer connected.
  function leave (device) {
    const session = seated.get(device)
    seated.delete(device)
    // "Play again" may have left this player out already, or the Host removed them.
    if (session && everyone(session).some(person => person.device === device)) update(session)
  }

  function start (device, { counters }) {
    const session = seated.get(device)
    if (session?.host.device !== device) {
      return refuse(device, 'host-required', 'Only the host can start the game.')
    }
    if (session.game) return refuse(device, 'game-in-progress', 'This game has already started.')
    if (session.players.length < 2) {
      return refuse(device, 'too-few-players', 'At least two players are needed to start the game.')
    }
    if (!Number.isInteger(counters) || counters < 1 || counters > 10) {
      return refuse(device, 'invalid-counters', 'Choose a whole number from 1 to 10 for starting counters.')
    }
    session.startingCounters = counters
    session.game = createGame({
      playerCount: session.players.length,
      counters,
      rollDie,
      newcomers: () => session.observers.length,
      seat: seats => seatObservers(session, seats),
      absent: () => awayTooLong(session),
      drop: places => places.forEach(place => takeAway(session, session.players[place], true))
    })
    update(session)
  }

  // When a Round is complete and the Game goes on, every Observer becomes a player, in the
  // order they came, with no Games won. Each takes the seat the Game gives them, which may be
  // that of a removed player: last in play order either way.
  function seatObservers (session, seats) {
    session.observers.forEach((observer, index) => {
      forgetRemoval(observer)
      session.players[seats[index]] = observer
    })
    session.observers = []
  }

  // Once the Game is over, every Observer is a player of the next one, last in the waiting
  // list in the order they came, with no Games won.
  function joinNextGame (session) {
    for (const observer of session.observers) forgetRemoval(observer)
    session.players.push(...session.observers)
    session.observers = []
  }

  function play (device, message) {
    const session = seated.get(device)
    if (!session?.game) return refuse(device, 'no-game', 'The game has not started.')
    const player = session.players.findIndex(player => player.device === device)
    const refusal = session.game.act(player, message)
    if (refusal) return refuse(device, refusal.reason, refusal.message)
    countWin(session)
    update(session)
  }

  // After each change to a Game. Nothing can change once it is over, so each win is
  // counted once. Those who watched it are then players of the next Game.
  function countWin (session) {
    const winner = session.game.winner()
    if (winner === null) return
    session.players[winner].gamesWon++
    joinNextGame(session)
  }

  // The Host takes the seat of a disconnected player away for good. During a Game the
  // others keep their places in order, so the player stays in the list until it is over.
  function remove (device, { name }) {
    const session = seated.get(device)
    if (session?.host.device !== device) {
      return refuse(device, 'host-required', 'Only the host can remove a player.')
    }
    const place = session.players.findIndex(player => player.name === name && !player.removed)
    if (place === -1) return refuse(device, 'unknown-player', `${name} is no longer in the session.`)
    const player = session.players[place]
    if (player.device.connected) {
      return refuse(device, 'player-connected', `${name} is connected, so you cannot remove them.`)
    }
    if (session.game) {
      const refusal = session.game.remove(place)
      if (refusal) return refuse(device, refusal.reason, refusal.message)
      takeAway(session, player)
      countWin(session)
    } else {
      session.players.splice(place, 1)
      session.removals.set(player.key, player.name)
      endSeat(session, player)
    }
    update(session)
  }

  // The Host takes the place of an Observer away for good, connected or not, so that a
  // removed player cannot keep coming back. Its key no longer gives them a place: they can
  // join again with a name, as anyone new. A device that is still connected is told at once.
  function removeObserver (device, { name }) {
    const session = seated.get(device)
    if (session?.host.device !== device) {
      return refuse(device, 'host-required', 'Only the host can remove someone who is watching.')
    }
    const observer = session.observers.find(observer => observer.name === name)
    if (!observer) return refuse(device, 'unknown-observer', `${name} is not watching this game.`)
    session.observers.splice(session.observers.indexOf(observer), 1)
    session.unwatched.add(observer.key)
    const { key } = observer
    endSeat(session, observer)
    if (seated.get(observer.device) === session) {
      seated.delete(observer.device)
      invite(observer.device, session, [key])
    }
    update(session)
  }

  // A player the Game put out for good, as the Host removed them or they were `dropped` for
  // being away, keeps their place in the list until it is over, without Games won. The
  // scoreboard no longer shows them.
  function takeAway (session, player, dropped = false) {
    Object.assign(player, { removed: true, gamesWon: 0, ...(dropped && { dropped }) })
    session.removals.set(player.key, player.name)
    session.drops[dropped ? 'add' : 'delete'](player.key)
    endSeat(session, player)
  }

  // Back to the waiting list in play order, without the players who are no longer connected.
  // The Observers who are connected join it last, in the order they came.
  function playAgain (device) {
    const session = seated.get(device)
    if (session?.host.device !== device) {
      return refuse(device, 'host-required', 'Only the host can start another game.')
    }
    if (!session.game) return refuse(device, 'no-game', 'The game has not started.')
    if (session.game.winner() === null) return refuse(device, 'game-in-progress', 'This game is not over yet.')
    session.players = inPlayOrder(session)
    session.game = null
    session.removals.clear()
    session.drops.clear()
    // A removal from watching was about that Game. The keys stay taken away, in `oldKeys`.
    session.unwatched.clear()
    for (const person of everyone(session)) {
      if (!person.device.connected && person.key !== null) endSeat(session, person)
    }
    // Their reason to watch, or to be told why they were not in the Game, no longer holds.
    for (const person of everyone(session)) forgetRemoval(person)
    session.players = everyone(session).filter(person => person.device.connected)
    session.observers = []
    update(session)
  }

  return {
    leave,

    // Handles one message from a player device. Anything malformed is refused. A page
    // numbers its messages from one connection to the next; `request` is that number.
    receive (device, message, request = 0) {
      if (seated.has(device) && (message?.type === 'create' || message?.type === 'join')) {
        refuseSecondSeat(device)
      } else if (message?.type === 'ping' && hasOnly(message, ['type'])) {
        // A browser cannot otherwise tell whether its connection still works.
        device.send({ type: 'pong' })
      } else if (message?.type === 'open' && isOpenRequest(message)) {
        open(device, message, request)
      } else if (message?.type === 'create' && typeof message.name === 'string') {
        create(device, message, request)
      } else if (message?.type === 'join' && isJoinRequest(message)) {
        join(device, message, request)
      } else if (message?.type === 'start' && hasOnly(message, ['type', 'counters'])) {
        start(device, message)
      } else if (message?.type === 'remove' && typeof message.name === 'string' && hasOnly(message, ['type', 'name'])) {
        remove(device, message)
      } else if (message?.type === 'remove-observer' && typeof message.name === 'string' && hasOnly(message, ['type', 'name'])) {
        removeObserver(device, message)
      } else if (message?.type === 'play-again' && hasOnly(message, ['type'])) {
        playAgain(device)
      } else if (typeof message?.type === 'string' && Object.hasOwn(GAME_MESSAGES, message.type) && hasOnly(message, GAME_MESSAGES[message.type])) {
        play(device, message)
      } else {
        refuse(device, 'bad-request', 'Something went wrong. Reload the page and try again.')
      }
    }
  }
}
