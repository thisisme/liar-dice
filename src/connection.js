// The device's connection to the game server. Messages sent before the
// connection opens are queued.
export function openConnection ({ onMessage, onClose }) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(`${protocol}//${location.host}/ws`)
  const queue = []

  socket.addEventListener('open', () => {
    queue.splice(0).forEach(data => socket.send(data))
  })
  socket.addEventListener('message', event => onMessage(JSON.parse(event.data)))
  socket.addEventListener('close', () => onClose())

  return {
    send (message) {
      const data = JSON.stringify(message)
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data)
      } else {
        queue.push(data)
      }
    }
  }
}
