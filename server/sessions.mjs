import { randomInt } from 'node:crypto'

// Letters only, without I and O, so a code is easy to read out and type.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 5
const MAX_PLAYERS = 8
const MAX_NAME_LENGTH = 20

// Names are unique within a Session, ignoring case and surrounding spaces.
// JavaScript has no Unicode case folding. Lower, upper, then lower case again
// gives every case form of a name the same key, including letters whose case
// mapping goes one way only: Σ, σ and ς; ß, ẞ and SS. NFKC matches look-alike
// forms such as ｆｕｌｌ width, before and after the case mapping.
function sameNameKey (name) {
  return name.trim().normalize('NFKC').toLowerCase().toUpperCase().toLowerCase().normalize('NFKC')
}

// All Sessions, held in memory only.
export function createSessions () {
  const sessions = new Map()
  // Devices that have a seat in a Session.
  const seated = new WeakSet()

  function newCode () {
    let code
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    } while (sessions.has(code))
    return code
  }

  function snapshot (session) {
    return {
      code: session.code,
      players: session.players.map(player => ({ name: player.name, host: player === session.host }))
    }
  }

  function refuse (device, reason, message) {
    device.send({ type: 'error', reason, message })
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

  // Every player gets the same Session, and is told which player they are.
  function sendToAll (session) {
    const shared = snapshot(session)
    session.players.forEach((player, you) => player.device.send({ type: 'session', session: shared, you }))
  }

  function create (device, message) {
    const name = message.name.trim()
    if (!nameAllowed(device, name)) return
    const player = { name, device }
    const session = { code: newCode(), players: [player], host: player }
    sessions.set(session.code, session)
    seated.add(device)
    sendToAll(session)
  }

  function join (device, message) {
    const code = message.code.trim().toUpperCase()
    const name = message.name.trim()
    if (!nameAllowed(device, name)) return
    const session = sessions.get(code)
    if (!session) {
      return refuse(device, 'unknown-session', `There is no session with the code ${code}. Check the code and try again.`)
    }
    if (session.players.length >= MAX_PLAYERS) {
      return refuse(device, 'session-full', 'This session already has eight players.')
    }
    const sameName = session.players.find(player => sameNameKey(player.name) === sameNameKey(name))
    if (sameName) {
      return refuse(device, 'name-taken', `Someone in this session is already called ${sameName.name}. Choose another name.`)
    }
    session.players.push({ name, device })
    seated.add(device)
    sendToAll(session)
  }

  return {
    // Handles one message from a player device. Anything malformed is refused.
    receive (device, message) {
      if (seated.has(device) && (message?.type === 'create' || message?.type === 'join')) {
        refuse(device, 'already-joined', 'You are already in a session. Reload the page to start again.')
      } else if (message?.type === 'create' && typeof message.name === 'string') {
        create(device, message)
      } else if (message?.type === 'join' && typeof message.name === 'string' && typeof message.code === 'string') {
        join(device, message)
      } else {
        refuse(device, 'bad-request', 'Something went wrong. Reload the page and try again.')
      }
    }
  }
}
