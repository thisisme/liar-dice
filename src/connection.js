// How long to wait before connecting again: twice as long each time, up to the most.
const FIRST_RETRY_AFTER = 1000
const LAST_RETRY_AFTER = 16000
// How long the server may take to answer before the connection counts as lost.
const ANSWER_WITHIN = 8000

// The device's connection to the game server, which is opened again whenever it is lost.
// The server answers every message. `greeting` gives the first one for each connection, or
// nothing. Messages sent before it first opens are queued.
export function openConnection ({ greeting, onMessage, onLost }) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const queue = []
  // The connection in use, or null while waiting to try again.
  let socket = null
  let timer = null
  let retryAfter = FIRST_RETRY_AFTER
  let stopped = false

  function connect () {
    const current = new WebSocket(`${protocol}//${location.host}/ws`)
    // A connection that was given up can still report late.
    const listen = (type, handle) => current.addEventListener(type, event => { if (socket === current) handle(event) })
    socket = current
    expectAnswer()
    listen('open', () => {
      ask(greeting() ?? { type: 'ping' })
      queue.splice(0).forEach(ask)
    })
    listen('message', event => {
      clearTimeout(timer)
      retryAfter = FIRST_RETRY_AFTER
      onMessage(JSON.parse(event.data))
    })
    listen('close', lose)
  }

  function ask (message) {
    socket.send(JSON.stringify(message))
    expectAnswer()
  }

  function expectAnswer () {
    clearTimeout(timer)
    timer = setTimeout(lose, ANSWER_WITHIN)
  }

  function giveUp () {
    clearTimeout(timer)
    const lost = socket
    socket = null
    lost?.close()
    queue.length = 0
  }

  function lose () {
    giveUp()
    timer = setTimeout(connect, retryAfter)
    retryAfter = Math.min(2 * retryAfter, LAST_RETRY_AFTER)
    onLost()
  }

  // A phone that was locked or changed network may have lost its connection unnoticed.
  function check () {
    if (stopped || document.visibilityState !== 'visible') return
    if (!socket) {
      clearTimeout(timer)
      connect()
    } else if (socket.readyState === WebSocket.OPEN) {
      ask({ type: 'ping' })
    }
  }

  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
  connect()

  return {
    send (message) {
      if (socket?.readyState === WebSocket.OPEN) ask(message)
      else queue.push(message)
    },
    // Closes the connection for good.
    stop () {
      stopped = true
      giveUp()
    }
  }
}
