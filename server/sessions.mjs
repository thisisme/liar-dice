import { randomBytes, randomInt } from 'node:crypto'
import { caseFold } from 'unicode-case-folding'
import { createGame } from './game.mjs'

// Letters only, without I and O, so a code is easy to read out and type.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 5
const MAX_PLAYERS = 8
const MAX_NAME_LENGTH = 20
// How long a Session lasts with nobody connected.
const ABANDONED_AFTER = 60 * 60 * 1000

// What a seated device can send during a Game, with the fields each message has.
const GAME_MESSAGES = {
  roll: ['type'],
  announce: ['type', 'hand', 'faces'],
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
// `request` is the number of the message with which that page last got it. `joinKeys` are
// the keys proposed by Joins of the pages that got this seat back, the latest last. They do
// not open it.
function newPlayer (name, device, { key = newKey(), opening }, request) {
  return { name, device, opening: Number.isSafeInteger(opening) ? opening : 0, request, key, joinKeys: new Set(), gamesWon: 0 }
}

// A page proposes one key until its seat is taken away, so a player needs few of them.
const MAX_JOIN_KEYS = 8

// Takes note of the keys of a page's Joins that may yet arrive for this seat.
function addJoinKeys ({ key: seatKey, joinKeys }, keys) {
  for (const key of keys.filter(key => KEY.test(key) && key !== seatKey)) {
    joinKeys.delete(key)
    joinKeys.add(key)
  }
  for (const key of [...joinKeys].slice(0, -MAX_JOIN_KEYS)) joinKeys.delete(key)
}

function hasOnly (message, fields) {
  return Object.keys(message).every(key => fields.includes(key))
}

// The keys a browser has for a Session, the latest first.
function areKeys (keys) {
  return Array.isArray(keys) && keys.every(key => typeof key === 'string')
}

function isOpenRequest ({ code, keys, opening }) {
  return typeof code === 'string' && areKeys(keys) && Number.isSafeInteger(opening)
}

// A browser proposes the key of its seat, so that it has the key even if the answer is
// lost. `keys` are those it already has.
function isJoinRequest ({ code, name, key, keys = [], opening }) {
  if (typeof code !== 'string' || typeof name !== 'string' || !areKeys(keys)) return false
  if (key === undefined) return keys.length === 0
  return typeof key === 'string' && KEY.test(key) && Number.isSafeInteger(opening)
}

// Names are already trimmed. Normalize compatibility forms such as full-width
// letters and use Unicode's locale-independent case folding for comparison.
function sameNameKey (name) {
  return caseFold(name.normalize('NFKC')).normalize('NFKC')
}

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

  // The Session as one player may see it.
  function viewFor (session, you) {
    return {
      code: session.code,
      players: session.players.map((player, index) => ({
        name: player.name,
        host: player === session.host,
        gamesWon: player.gamesWon,
        ...(player.removed ? { removed: true } : !player.device.connected && { disconnected: true }),
        ...(session.game && { counters: session.game.counters(index) })
      })),
      ...(session.game && { startingCounters: session.startingCounters, game: session.game.viewFor(you) })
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
    return true
  }

  // The place of the player with the first of these keys that has a seat, or -1.
  function placeWithKey ({ players }, keys) {
    const seatKey = keys.find(key => players.some(player => player.key === key))
    return players.findIndex(player => player.key === seatKey)
  }

  // Takes the seat of a player away for good. Their page may still send its Join again, if
  // the answer was lost, so no key of such a Join may give them another seat.
  function endSeat (session, player) {
    for (const key of [player.key, ...player.joinKeys]) session.oldKeys.add(key)
    player.key = null
  }

  // Tells a device that it has no seat, and whether the latest of its keys had one.
  function invite (device, session, key) {
    device.send({ type: 'invited', ...(session.oldKeys.has(key) && { removed: true }) })
  }

  // A player gets the Session as they may see it, and is told which player they are.
  function sendTo (session, you) {
    const { device, key } = session.players[you]
    device.send({ type: 'session', session: viewFor(session, you), you, key })
  }

  // A Host who is not connected passes the role to the next connected player in order.
  function passOnHost ({ players, host }) {
    const place = players.indexOf(host)
    const inOrder = [...players.slice(place), ...players.slice(0, place)]
    return inOrder.find(player => player.device.connected) ?? host
  }

  // After every change to the Session or to who is connected.
  function update (session) {
    session.host = passOnHost(session)
    clearTimeout(session.ending)
    if (session.players.some(player => player.device.connected)) {
      session.players.forEach((_, you) => sendTo(session, you))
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
    const session = { code: newCode(), players: [player], host: player, oldKeys: new Set() }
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
    // The same request again, as its answer was lost, or a browser that has a seat already.
    // That player keeps the name they first joined with.
    const you = placeWithKey(session, [message.key, ...message.keys ?? []])
    if (you !== -1) {
      const player = session.players[you]
      if (takeSeat(device, session, you, message.opening, request)) addJoinKeys(player, [message.key])
      return
    }
    if (session.oldKeys.has(message.key)) return invite(device, session, message.key)
    if (session.game) return refuse(device, 'game-in-progress', 'This game has already started.')
    if (session.players.length >= MAX_PLAYERS) {
      return refuse(device, 'session-full', 'This session already has eight players.')
    }
    const nameKey = sameNameKey(name)
    const sameName = session.players.find(player => sameNameKey(player.name) === nameKey)
    if (sameName) {
      return refuse(device, 'name-taken', `Someone in this session is already called ${sameName.name}. Choose another name.`)
    }
    session.players.push(newPlayer(name, device, message, request))
    seated.set(device, session)
    update(session)
  }

  // A device opens the link of a Session: back to its seat, or else free to join.
  function open (device, message, request) {
    const code = message.code.trim().toUpperCase()
    const session = sessions.get(code)
    if (!session) {
      return refuse(device, 'session-ended', `Session ${code} has ended or does not exist. Start a new session, or check the code.`)
    }
    const you = placeWithKey(session, message.keys)
    if (you === -1) return invite(device, session, message.keys[0])
    const player = session.players[you]
    // The keys before that of the seat were proposed by Joins of this page that got no
    // answer. They can still arrive, and must not give a removed player another seat.
    const proposed = message.keys.slice(0, message.keys.indexOf(player.key))
    if (takeSeat(device, session, you, message.opening, request)) addJoinKeys(player, proposed)
  }

  // Gives the device of a player who has shown the key their seat. Returns whether that page
  // has it now.
  function takeSeat (device, session, you, opening, request) {
    const player = session.players[you]
    if (player.device === device) {
      sendTo(session, you)
      return true
    }
    if (seated.has(device)) {
      refuseSecondSeat(device)
      return false
    }
    // An earlier page that connects again by itself leaves the seat to the latest.
    if (opening < player.opening) {
      device.send({ type: 'replaced' })
      return false
    }
    // Held up on an earlier connection of the page that has the seat, which gave that
    // connection up and needs no answer there.
    if (opening === player.opening && request < player.request) return true
    // The player has left the device before, even if the server has not noticed yet that
    // its connection is lost, or it is another tab. So a Host passes the role on.
    const before = player.device
    before.send({ type: 'replaced' })
    before.close()
    leave(before)
    Object.assign(player, { device, opening, request })
    seated.set(device, session)
    update(session)
    return true
  }

  // Takes note, once, that a device is no longer connected.
  function leave (device) {
    const session = seated.get(device)
    seated.delete(device)
    // "Play again" may have left this player out already, or the Host removed them.
    if (session?.players.some(player => player.device === device)) update(session)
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
    session.game = createGame({ playerCount: session.players.length, counters, rollDie })
    update(session)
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
  // counted once.
  function countWin ({ game, players }) {
    const winner = game.winner()
    if (winner !== null) players[winner].gamesWon++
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
      player.removed = true
      countWin(session)
    } else {
      session.players.splice(place, 1)
    }
    endSeat(session, player)
    update(session)
  }

  // Back to the waiting list, without the players who are no longer connected.
  function playAgain (device) {
    const session = seated.get(device)
    if (session?.host.device !== device) {
      return refuse(device, 'host-required', 'Only the host can start another game.')
    }
    if (!session.game) return refuse(device, 'no-game', 'The game has not started.')
    if (session.game.winner() === null) return refuse(device, 'game-in-progress', 'This game is not over yet.')
    session.game = null
    for (const player of session.players) {
      if (!player.device.connected && !player.removed) endSeat(session, player)
    }
    session.players = session.players.filter(player => player.device.connected)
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
