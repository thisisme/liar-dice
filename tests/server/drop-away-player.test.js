import { afterEach, describe, expect, test, vi } from 'vitest'
import { accept, announce, challenge, FIVE_ACES, FIVE_NINES, roll, startGame } from './game-table.js'

const FOUR = ['Anna', 'Bo', 'Cleo', 'Dilan']
const FIVE = [...FOUR, 'Eli']
// The opening roll-off of a Game of four that Anna wins.
const ROLL_OFF_OF_FOUR = [FIVE_ACES, FIVE_NINES, FIVE_NINES, FIVE_NINES]

const remove = name => ({ type: 'remove', name })
const countersOf = session => session.players.map(({ counters }) => counters)

// A Game at a table where players can leave and come back. `phones` has only those who are
// connected, by name. Every action resolves with what each of them received.
async function openTable (throws, options) {
  const { server, code, devices } = await startGame(throws, options)
  const phones = Object.fromEntries(devices.map((device, player) => [options.names[player], device]))
  const everyone = async () => Object.fromEntries(await Promise.all(
    Object.entries(phones).map(async ([name, device]) => [name, (await device.next('session')).session])
  ))
  const table = {
    server,
    code,
    phones,
    act (name, message) {
      phones[name].send(message)
      return everyone()
    },
    // Resolves with the key of the seat that the player had.
    async leave (name) {
      const device = phones[name]
      delete phones[name]
      device.close()
      await device.closed()
      await everyone()
      return device.key
    },
    // Opens the link again in the same browser. Resolves with the answer.
    async back (name, key) {
      const device = await server.connect()
      const answer = await device.open(code, key)
      await everyone()
      phones[name] = device
      return answer
    },
    // Someone new joins by code.
    async join (name) {
      const device = await server.connect()
      device.send({ type: 'join', code, name })
      await everyone()
      phones[name] = device
      return (await device.next('session')).session
    },
    // The starter throws five dice and announces Five of a kind of 6, which the next player
    // Challenges. What they reveal decides who puts a Counter in the Pot.
    async playRound (starter, challenger) {
      await table.act(starter, roll)
      await table.act(starter, announce('Five of a kind', 6))
      return table.act(challenger, challenge)
    },
    async refused (name, message) {
      phones[name].send(message)
      const answer = await phones[name].next()
      expect(answer.type).toBe('error')
      return answer.reason
    }
  }
  return table
}

// A table of four at which Dilan has won one Game, and the Host has started another with
// three Counters each, in which Anna starts. The first Game uses three throws.
async function afterDilanWon (throws) {
  const table = await openTable([FIVE_NINES, FIVE_NINES, FIVE_NINES, ...ROLL_OFF_OF_FOUR, ...throws], { names: FOUR, counters: 1 })
  // Each announcer has fewer than announced, so the one who Challenges wins every Round.
  await table.playRound('Anna', 'Bo')
  await table.playRound('Bo', 'Cleo')
  const { Anna: over } = await table.playRound('Cleo', 'Dilan')
  expect(over.game).toMatchObject({ phase: 'over', winner: 3 })
  await table.act('Anna', { type: 'play-again' })
  const { Anna: session } = await table.act('Anna', { type: 'start', counters: 3 })
  expect(session.players[3]).toMatchObject({ name: 'Dilan', gamesWon: 1, counters: 3 })
  return table
}

describe('a player away for a whole Round', () => {
  test('is dropped when the Round after the one they left in is complete, the same way on every device', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES, FIVE_ACES], { names: FOUR })
    await table.act('Anna', roll)
    await table.leave('Dilan')
    await table.act('Anna', announce('Five of a kind', 6))
    const afterFirst = await table.act('Bo', challenge)

    for (const session of Object.values(afterFirst)) {
      expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, disconnected: true, counters: 3 })
      expect(session.game).not.toHaveProperty('dropped')
    }

    const received = await table.playRound('Bo', 'Cleo')

    expect(Object.keys(received)).toEqual(['Anna', 'Bo', 'Cleo'])
    for (const session of Object.values(received)) {
      expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, removed: true, dropped: true, counters: 0 })
      expect(countersOf(session)).toEqual([3, 2, 2, 0])
      expect(session.game).toMatchObject({ turn: 2, phase: 'roll', dropped: [3] })
      expect(session.game).not.toHaveProperty('cancelled')
    }
    // The line stays until the next starter rolls, and the Turn passes Dilan by.
    const { Anna } = await table.act('Cleo', roll)
    expect(Anna.game).not.toHaveProperty('dropped')
    expect((await table.act('Cleo', announce('One pair', 2))).Anna.game.turn).toBe(0)
    expect(await table.refused('Anna', remove('Dilan'))).toBe('unknown-player')
  })

  test('who leaves between two Rounds is dropped when the whole Round after the next one is complete', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES, FIVE_ACES], { names: FIVE })
    await table.playRound('Anna', 'Bo')
    await table.leave('Eli')

    const { Anna: afterNext } = await table.playRound('Bo', 'Cleo')
    expect(afterNext.players[4]).toMatchObject({ disconnected: true, counters: 3 })
    expect(afterNext.game).not.toHaveProperty('dropped')

    const { Anna: session } = await table.playRound('Cleo', 'Dilan')
    expect(session.players[4]).toMatchObject({ removed: true, dropped: true, counters: 0 })
    expect(session.game).toMatchObject({ turn: 3, phase: 'roll', dropped: [4] })
  })

  test('who comes back before then keeps their seat, Counters and Games won, and is away anew when they leave again', async () => {
    const table = await afterDilanWon([FIVE_ACES, FIVE_ACES])
    await table.act('Anna', roll)
    const key = await table.leave('Dilan')
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    await table.act('Bo', roll)

    const { you, session } = await table.back('Dilan', key)
    expect(you).toBe(3)
    expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 1, counters: 3 })

    await table.leave('Dilan')
    await table.act('Bo', announce('Five of a kind', 6))
    const { Anna: afterSecond } = await table.act('Cleo', challenge)
    expect(afterSecond.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 1, disconnected: true, counters: 3 })
    expect(afterSecond.game).not.toHaveProperty('dropped')
  })

  describe('while the Game waits for them', () => {
    afterEach(() => { vi.useRealTimers() })

    test('is not dropped: only the Host can remove them', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const table = await openTable([FIVE_ACES, FIVE_ACES], { names: FOUR })
      await table.leave('Dilan')
      await table.playRound('Anna', 'Bo')
      await table.act('Bo', roll)
      await table.act('Bo', announce('One pair', 2))
      await table.act('Cleo', accept)
      const { Anna: waiting } = await table.act('Cleo', announce('One pair', 3))
      expect(waiting.game).toMatchObject({ turn: 3, phase: 'respond' })

      vi.advanceTimersByTime(5 * 60 * 60 * 1000)

      expect(await table.refused('Anna', challenge)).toBe('not-your-turn')
      const received = await table.act('Anna', remove('Dilan'))
      for (const session of Object.values(received)) {
        expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, removed: true, counters: 0 })
        expect(session.game).toMatchObject({ turn: 0, phase: 'roll', cancelled: 3 })
        expect(session.game).not.toHaveProperty('dropped')
      }
    })
  })

  test('who would start the next Round is dropped first, and the next player starts it', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES], { names: FOUR })
    await table.act('Anna', roll)
    await table.leave('Dilan')
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    await table.act('Bo', roll)
    await table.act('Bo', announce('One pair', 2))
    await table.leave('Cleo')

    // Cancelling the Round on Cleo's Turn completes it.
    const { Anna: session } = await table.act('Anna', remove('Cleo'))

    expect(session.players[2]).toEqual({ name: 'Cleo', host: false, gamesWon: 0, removed: true, counters: 0 })
    expect(session.players[3]).toMatchObject({ removed: true, dropped: true, counters: 0 })
    expect(session.game).toMatchObject({ turn: 0, phase: 'roll', cancelled: 2, dropped: [3] })
  })

  test('leaves the last player with Counters the winner, and is told why when they return', async () => {
    const table = await openTable([FIVE_NINES, FIVE_NINES], { names: FOUR, counters: 1 })
    const key = await table.leave('Dilan')
    await table.playRound('Anna', 'Bo')

    const received = await table.playRound('Bo', 'Cleo')

    for (const session of Object.values(received)) {
      expect(session.game).toMatchObject({ turn: null, phase: 'over', winner: 2, dropped: [3] })
      expect(session.players.map(({ gamesWon }) => gamesWon)).toEqual([0, 0, 1, 0])
    }
    const { you, session, removed, dropped } = await table.back('Dilan', key)
    expect({ you, removed, dropped }).toEqual({ you: 4, removed: true, dropped: true })
    expect(session.players[4]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, nextGame: true })
  })

  test('loses their Games won, as one the Host removes does', async () => {
    const table = await afterDilanWon([FIVE_ACES, FIVE_ACES])
    const key = await table.leave('Dilan')
    await table.playRound('Anna', 'Bo')

    const { Anna: session } = await table.playRound('Bo', 'Cleo')

    expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, removed: true, dropped: true, counters: 0 })
    // They come back as someone new, with no Games won.
    const { session: watched } = await table.back('Dilan', key)
    expect(watched.observers).toEqual([{ name: 'Dilan' }])
  })
})

describe('several players away at once', () => {
  test('are dropped in play order while another player still has Counters, who then wins', async () => {
    const table = await openTable([FIVE_NINES], { names: FOUR, counters: 1 })
    await table.act('Anna', roll)
    await table.leave('Cleo')
    await table.leave('Dilan')
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    await table.leave('Bo')

    // Cancelling the Round on Bo's Turn completes it, with Anna out.
    const { Anna: session } = await table.act('Anna', remove('Bo'))

    expect(session.game).toMatchObject({ turn: null, phase: 'over', winner: 3, cancelled: 1, dropped: [2] })
    expect(countersOf(session)).toEqual([0, 0, 0, 1])
    expect(session.players.map(({ gamesWon }) => gamesWon)).toEqual([0, 0, 0, 1])
  })
})

describe('a player who is out and away for a whole Round', () => {
  test('is dropped also when that Round makes a winner, and is told why on returning', async () => {
    const table = await openTable([FIVE_NINES, FIVE_NINES, FIVE_NINES], { names: FOUR, counters: 1 })
    await table.playRound('Anna', 'Bo')
    const key = await table.leave('Anna')
    await table.playRound('Bo', 'Cleo')

    const received = await table.playRound('Cleo', 'Dilan')

    for (const session of Object.values(received)) {
      expect(session.game).toMatchObject({ phase: 'over', winner: 3, dropped: [0] })
      expect(session.players[0]).toEqual({ name: 'Anna', host: false, gamesWon: 0, removed: true, dropped: true, counters: 0 })
      expect(session.players[3].gamesWon).toBe(1)
    }
    const { you, removed, dropped } = await table.back('Anna', key)
    expect({ you, removed, dropped }).toEqual({ you: 4, removed: true, dropped: true })
  })
})

describe('a player the Game waits for', () => {
  test('is not dropped when the Host removes another player and so cancels the Round', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES], { names: FOUR })
    await table.act('Anna', roll)
    await table.leave('Dilan')
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    await table.act('Bo', roll)
    await table.act('Bo', announce('One pair', 2))
    await table.act('Cleo', accept)
    await table.act('Cleo', announce('One pair', 3))
    await table.leave('Cleo')

    // Cleo's Announcement awaits Dilan's answer.
    const { Anna: session } = await table.act('Anna', remove('Cleo'))

    expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, disconnected: true, counters: 3 })
    expect(session.game).toMatchObject({ turn: 3, phase: 'roll', cancelled: 2 })
    expect(session.game).not.toHaveProperty('dropped')
    const { Anna: after } = await table.act('Anna', remove('Dilan'))
    expect(after.game).toMatchObject({ turn: 0, phase: 'roll', cancelled: 3 })
  })
})

describe('a player the Host removes', () => {
  test('loses their Games won', async () => {
    const table = await afterDilanWon([])
    await table.leave('Dilan')

    const { Anna: session } = await table.act('Anna', remove('Dilan'))

    expect(session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, removed: true, counters: 0 })
  })
})

describe('a dropped player who returns', () => {
  test('watches the Game, is told why, and is seated when the Round is complete', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES, FIVE_ACES], { names: FOUR })
    const key = await table.leave('Dilan')
    await table.playRound('Anna', 'Bo')
    await table.playRound('Bo', 'Cleo')

    const answer = await table.back('Dilan', key)

    expect(answer).toMatchObject({ type: 'session', you: null, watching: { place: 0, removed: true, dropped: true } })
    expect(answer.session.observers).toEqual([{ name: 'Dilan' }])
    await table.act('Cleo', roll)
    await table.act('Cleo', announce('Five of a kind', 6))
    const { Dilan: seated } = await table.act('Anna', challenge)
    expect(seated.players[4]).toMatchObject({ name: 'Dilan', counters: 2, gamesWon: 0 })
    expect(seated.game.seated).toEqual([4])
  })

  test('by code in the same browser watches under the name they type, and is told why', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES], { names: FOUR })
    const key = await table.leave('Dilan')
    await table.playRound('Anna', 'Bo')
    await table.playRound('Bo', 'Cleo')
    const device = await table.server.connect()

    device.send({ type: 'join', code: table.code, name: 'Dee', key: 'k'.repeat(22), keys: [key], opening: 99 })

    expect(await device.next('session')).toMatchObject({ you: null, watching: { place: 0, removed: true, dropped: true } })
  })

  test('is told only that the Host removed them if the Host did', async () => {
    const table = await openTable([], { names: FOUR })
    const key = await table.leave('Dilan')
    await table.act('Anna', remove('Dilan'))

    const { watching } = await table.back('Dilan', key)

    expect(watching).toEqual({ place: 0, removed: true })
  })
})

describe('an Observer seated when a player is dropped', () => {
  test('takes a new seat, not the one the drop names, with the lowest Counters of those who still have some', async () => {
    const table = await openTable([FIVE_ACES, FIVE_NINES, FIVE_NINES], { names: ['Anna', 'Bo'], counters: 4 })
    await table.join('Eli')
    const { Eli: first } = await table.playRound('Anna', 'Bo')
    expect(first.game.seated).toEqual([2])
    // Eli announces more than the dice show, and leaves before Anna Challenges.
    await table.act('Bo', roll)
    await table.act('Bo', announce('Highest single number', 1))
    await table.act('Eli', accept)
    await table.act('Eli', announce('Five of a kind', 6))
    await table.leave('Eli')
    const { Anna: second } = await table.act('Anna', challenge)
    expect(countersOf(second)).toEqual([4, 3, 2])
    await table.join('Finn')

    const { Finn: session } = await table.playRound('Anna', 'Bo')

    expect(session.game).toMatchObject({ dropped: [2], seated: [3] })
    expect(session.players.map(({ name }) => name)).toEqual(['Anna', 'Bo', 'Eli', 'Finn'])
    expect(countersOf(session)).toEqual([3, 3, 0, 3])
  })
})
