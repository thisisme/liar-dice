import { expect, onTestFinished } from 'vitest'
import { startGameServer } from './player-device.js'

export const FIVE_NINES = [1, 1, 1, 1, 1]
export const FIVE_ACES = [6, 6, 6, 6, 6]

// Starts a Game in which Anna (player 0) wins the roll-off and starts. Each later
// throw of five dice comes from `throws`. `everyone` is each player's latest view.
export async function startGame (throws, { names = ['Anna', 'Bo', 'Cleo'], counters = 3 } = {}) {
  const rollOff = names.map((_, player) => player === 0 ? FIVE_ACES : FIVE_NINES)
  const dice = [...rollOff, ...throws].flat()
  const server = await startGameServer({
    rollDie () {
      if (!dice.length) throw new Error('The Game used more dice than expected.')
      return dice.shift()
    }
  })
  onTestFinished(() => server.stop())
  const devices = [await server.connect()]
  const { code } = await devices[0].create(names[0])
  for (const name of names.slice(1)) {
    const device = await server.connect()
    await device.join(code, name)
    await Promise.all(devices.map(other => other.next('session')))
    devices.push(device)
  }

  const everyone = () => Promise.all(devices.map(async device => (await device.next()).session))
  return {
    server,
    code,
    devices,
    views: await act(0, { type: 'start', counters }),
    act,
    // Sends a message that must be refused, and resolves with the reason.
    async refused (player, message) {
      devices[player].send(message)
      const answer = await devices[player].next()
      expect(answer.type).toBe('error')
      return answer.reason
    }
  }

  // One player acts, and every device gets the new state. Resolves with what each received.
  async function act (player, message) {
    devices[player].send(message)
    return everyone()
  }
}

export const announce = (hand, ...faces) => ({ type: 'announce', hand, faces })
// The same Announcement, naming these leftover dice (Kickers) too, highest first.
export const withKickers = (announcement, ...kickers) => ({ ...announcement, kickers })
export const roll = { type: 'roll' }
export const accept = { type: 'accept' }
export const challenge = { type: 'challenge' }
export const openRoll = die => ({ type: 'open-roll', die })
export const hiddenRoll = (...dice) => ({ type: 'hidden-roll', dice })
