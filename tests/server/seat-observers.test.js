import { describe, expect, onTestFinished, test } from 'vitest'
import { accept, announce, challenge, FIVE_ACES, FIVE_NINES, roll, startGame } from './game-table.js'

const remove = name => ({ type: 'remove', name })
const names = session => session.players.map(player => player.name)
const countersOf = session => session.players.map(({ counters }) => counters)

// A Game where players can leave and others can join while it runs. `phones` has everyone
// who is connected, by name, players and Observers alike. Every action resolves with the
// Session message each of them received.
async function openTable (throws, options) {
  const { server, code, devices } = await startGame(throws, options)
  const { names: players = ['Anna', 'Bo', 'Cleo'] } = options ?? {}
  const phones = Object.fromEntries(devices.map((device, player) => [players[player], device]))
  const everyone = async () => Object.fromEntries(await Promise.all(
    Object.entries(phones).map(async ([name, device]) => [name, await device.next('session')])
  ))
  const table = {
    server,
    code,
    phones,
    act (name, message) {
      phones[name].send(message)
      return everyone()
    },
    // Someone new joins the Game in progress.
    async join (name) {
      const device = await server.connect()
      device.send({ type: 'join', code, name })
      phones[name] = device
      return everyone()
    },
    async leave (name) {
      const device = phones[name]
      delete phones[name]
      device.close()
      await device.closed()
      await everyone()
      return device
    }
  }
  onTestFinished(() => server.stop())
  return table
}

describe('seating Observers when a Round is complete', () => {
  test('an Observer watches until the Challenge, then is seated last with the lowest count among players who have Counters', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES])
    let seen = await table.join('Dilan')
    expect(seen.Dilan).toMatchObject({ you: null, watching: { place: 0 } })

    seen = await table.act('Anna', roll)
    seen = await table.act('Anna', announce('Five of a kind', 6))
    // Never mid-Round.
    expect(seen.Dilan.you).toBeNull()
    expect(names(seen.Anna.session)).toEqual(['Anna', 'Bo', 'Cleo'])

    // The announcement is true, so Bo loses a Counter: the lowest is now his 2.
    seen = await table.act('Bo', challenge)
    for (const { session } of Object.values(seen)) {
      expect(session.players).toEqual([
        { name: 'Anna', host: true, gamesWon: 0, counters: 3 },
        { name: 'Bo', host: false, gamesWon: 0, counters: 2 },
        { name: 'Cleo', host: false, gamesWon: 0, counters: 3 },
        { name: 'Dilan', host: false, gamesWon: 0, counters: 2, seatedWith: 2 }
      ])
      expect(session.observers).toBeUndefined()
      expect(session.game).toMatchObject({ phase: 'roll', turn: 1, seated: [3], result: { loser: 1 } })
    }
    expect(seen.Dilan.you).toBe(3)
    expect(seen.Dilan.watching).toBeUndefined()

    // Seated for the next Round: they keep their place in it, and play when it is their Turn.
    seen = await table.act('Bo', roll)
    expect(seen.Anna.session.game.seated).toBeUndefined()
    expect(seen.Anna.session.players[3].seatedWith).toBe(2)
    seen = await table.act('Bo', announce('One pair', 6))
    expect(seen.Cleo.session.game.turn).toBe(2)
    seen = await table.act('Cleo', accept)
    seen = await table.act('Cleo', announce('Two pair', 6, 5))
    expect(seen.Dilan.session.game.turn).toBe(3)
    seen = await table.act('Dilan', challenge)
    expect(countersOf(seen.Dilan.session)).toEqual([3, 2, 3, 1])
    expect(seen.Dilan.session.game.turn).toBe(3)
  })

  test('players who are out do not count for the lowest, and the next player after an out challenger may be the one seated', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1 })
    await table.join('Dilan')
    await table.join('Ebba')
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 6))
    await table.act('Bo', accept)
    await table.act('Bo', announce('Five of a kind', 6))
    // Cleo loses her only Counter and is out: she stays out.
    const seen = await table.act('Cleo', challenge)

    const { session } = seen.Ebba
    expect(names(session)).toEqual(['Anna', 'Bo', 'Cleo', 'Dilan', 'Ebba'])
    expect(countersOf(session)).toEqual([1, 1, 0, 1, 1])
    expect(session.game).toMatchObject({ seated: [3, 4], turn: 3 })
    expect(seen.Dilan.you).toBe(3)
    expect(seen.Ebba.you).toBe(4)
  })

  test('a disconnected player counts for the lowest, and a disconnected Observer is seated too', async () => {
    const table = await openTable([FIVE_NINES])
    await table.join('Dilan')
    await table.join('Ebba')
    await table.leave('Ebba')
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    await table.leave('Anna')
    // Anna's announcement was false: she has the lowest count while she is away.
    const seen = await table.act('Bo', challenge)

    const { session } = seen.Dilan
    expect(session.players.slice(3)).toEqual([
      { name: 'Dilan', host: false, gamesWon: 0, counters: 2, seatedWith: 2 },
      { name: 'Ebba', host: false, gamesWon: 0, counters: 2, seatedWith: 2, disconnected: true }
    ])
    expect(session.players[0]).toMatchObject({ name: 'Anna', counters: 2, disconnected: true })
    expect(session.observers).toBeUndefined()
  })

  test('a Round cancelled by a removal seats the Observers, and the next player after the removed one starts', async () => {
    const table = await openTable([FIVE_ACES])
    await table.join('Dilan')
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 6))
    await table.leave('Bo')
    const seen = await table.act('Anna', remove('Bo'))

    const { session } = seen.Dilan
    expect(names(session)).toEqual(['Anna', 'Bo', 'Cleo', 'Dilan'])
    expect(countersOf(session)).toEqual([3, 0, 3, 3])
    expect(session.game).toMatchObject({ phase: 'roll', cancelled: 1, seated: [3], turn: 2 })
    expect(seen.Dilan.you).toBe(3)
  })

  test('removing a player the Round does not wait for completes no Round, so nobody is seated', async () => {
    const table = await openTable([FIVE_ACES])
    await table.join('Dilan')
    await table.act('Anna', roll)
    await table.leave('Cleo')
    const seen = await table.act('Anna', remove('Cleo'))

    expect(seen.Dilan.you).toBeNull()
    expect(seen.Dilan.session.observers).toEqual([{ name: 'Dilan' }])
    expect(names(seen.Dilan.session)).toEqual(['Anna', 'Bo', 'Cleo'])
    expect(seen.Dilan.session.game.seated).toBeUndefined()
  })

  test('a removed player who watches is seated under their old name with no Games won, and can be removed again', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo', 'Dilan'] })
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 6))
    const bo = await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    // Back as an Observer, told why, then seated once Cleo's Round is complete.
    const again = await table.server.connect()
    table.phones.Bo = again
    const [watching] = await Promise.all([
      again.open(table.code, bo.key),
      ...['Anna', 'Cleo', 'Dilan'].map(name => table.phones[name].next('session'))
    ])
    expect(watching).toMatchObject({ you: null, watching: { place: 0, removed: true } })
    await table.act('Cleo', roll)
    await table.act('Cleo', announce('Five of a kind', 6))
    const seen = await table.act('Dilan', challenge)

    const { session } = seen.Bo
    expect(session.players.map(({ name, removed, counters, gamesWon }) => ({ name, removed, counters, gamesWon }))).toEqual([
      { name: 'Anna', removed: undefined, counters: 3, gamesWon: 0 },
      { name: 'Bo', removed: true, counters: 0, gamesWon: 0 },
      { name: 'Cleo', removed: undefined, counters: 3, gamesWon: 0 },
      { name: 'Dilan', removed: undefined, counters: 2, gamesWon: 0 },
      { name: 'Bo', removed: undefined, counters: 2, gamesWon: 0 }
    ])
    expect(seen.Bo.you).toBe(4)
    expect(seen.Bo.watching).toBeUndefined()

    // The Host removes the Bo who is seated now, not the one who was removed before.
    await table.leave('Bo')
    const after = await table.act('Anna', remove('Bo'))
    expect(after.Anna.session.players.filter(({ removed }) => removed)).toHaveLength(2)
    expect(after.Anna.session.players[4]).toMatchObject({ name: 'Bo', removed: true, counters: 0 })
  })

  test('Observers at the last Challenge are not seated: they join the waiting list with "Play again", as anyone who joins until then', async () => {
    // The second Game's roll-off: Anna wins it again.
    const table = await openTable([FIVE_ACES, FIVE_ACES, FIVE_NINES, FIVE_NINES, FIVE_NINES], { names: ['Anna', 'Bo'], counters: 1 })
    await table.join('Cleo')
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    let seen = await table.act('Bo', challenge)
    expect(seen.Cleo.you).toBeNull()
    expect(seen.Cleo.session.game).toMatchObject({ phase: 'over', winner: 0 })
    expect(seen.Cleo.session.game.seated).toBeUndefined()
    expect(names(seen.Cleo.session)).toEqual(['Anna', 'Bo'])

    seen = await table.join('Dilan')
    expect(seen.Dilan).toMatchObject({ you: null, watching: { place: 1 } })
    expect(seen.Anna.session.observers).toEqual([{ name: 'Cleo' }, { name: 'Dilan' }])

    seen = await table.act('Anna', { type: 'play-again' })
    expect(names(seen.Dilan.session)).toEqual(['Anna', 'Bo', 'Cleo', 'Dilan'])
    seen = await table.act('Anna', { type: 'start', counters: 4 })
    expect(countersOf(seen.Dilan.session)).toEqual([4, 4, 4, 4])
    expect(seen.Dilan.session.players.every(player => !('seatedWith' in player))).toBe(true)
  })
})
