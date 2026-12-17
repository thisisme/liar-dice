// How long to wait before connecting again: twice as long each time, up to the most.
const FIRST_RETRY_AFTER = 1000
const LAST_RETRY_AFTER = 16000
// How long the server may take to answer before the connection counts as lost.
const ANSWER_WITHIN = 8000
// How often an open page checks that its connection still works.
const CHECK_INTERVAL = 15000

// The device's connection to the game server, which is opened again whenever it is lost.
// Messages are numbered, and the server's answer to each repeats its number as `answers`.
// The numbers go on from one connection to the next, so the server can also tell that a
// message of an earlier connection arrived late.
// `greeting` gives the first message for each connection, or nothing. Messages sent before
// it first opens are queued.
export function openConnection ({ greeting, onMessage, onLost }) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const queue = []
  // The connection in use, or null while waiting to try again.
  let socket = null
  let timer = null
  let retryAfter = FIRST_RETRY_AFTER
  let stopped = false
  let lastId = 0
  // The messages the server has still to answer. Nothing else it sends shows that they
  // arrived.
  const unanswered = new Set()

  function connect () {
    const current = new WebSocket(`${protocol}//${location.host}/ws`)
    // A connection that was given up can still report late.
    const listen = (type, handle) => current.addEventListener(type, event => { if (socket === current) handle(event) })
    socket = current
    expectAnswer()
    listen('open', () => {
      ask(number(greeting() ?? { type: 'ping' }))
      queue.splice(0).forEach(ask)
    })
    listen('message', event => {
      const message = JSON.parse(event.data)
      if (unanswered.delete(message.answers)) {
        retryAfter = FIRST_RETRY_AFTER
        if (unanswered.size) expectAnswer()
        else clearTimeout(timer)
      }
      onMessage(message)
    })
    listen('close', lose)
  }

  const number = message => ({ ...message, id: ++lastId })

  function ask (message) {
    socket.send(JSON.stringify(message))
    if (!unanswered.size) expectAnswer()
    unanswered.add(message.id)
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
    unanswered.clear()
  }

  function lose () {
    giveUp()
    timer = setTimeout(connect, retryAfter)
    retryAfter = Math.min(2 * retryAfter, LAST_RETRY_AFTER)
    onLost()
  }

  // A connection can be lost without the browser noticing.
  function check () {
    if (socket?.readyState === WebSocket.OPEN) ask(number({ type: 'ping' }))
  }

  // That is likely when a phone was locked or changed network. Then there is also no
  // reason to wait any longer before connecting again.
  function wake () {
    if (stopped || document.visibilityState !== 'visible') return
    if (socket) return check()
    clearTimeout(timer)
    connect()
  }

  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  const checks = setInterval(check, CHECK_INTERVAL)
  connect()

  return {
    // Returns the number of the message.
    send (message) {
      const numbered = number(message)
      if (socket?.readyState === WebSocket.OPEN) ask(numbered)
      else queue.push(numbered)
      return numbered.id
    },
    // Closes the connection for good.
    stop () {
      stopped = true
      clearInterval(checks)
      giveUp()
    }
  }
}
