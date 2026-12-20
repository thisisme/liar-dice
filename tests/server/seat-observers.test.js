import { describe, expect, test } from 'vitest'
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
      // What the others then received.
      table.seen = await everyone()
      return device
    }
  }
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

  test('Observers at the last Challenge, and anyone who joins until "Play again", are in the waiting list of the next Game at once', async () => {
    // The second Game's roll-off: Cleo wins it.
    const table = await openTable([FIVE_ACES, FIVE_NINES, FIVE_ACES, FIVE_NINES], { names: ['Anna', 'Bo'], counters: 1 })
    await table.join('Cleo')
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    let seen = await table.act('Bo', challenge)
    expect(seen.Cleo.session.game).toMatchObject({ phase: 'over', winner: 0 })
    expect(seen.Cleo.session.game.seated).toBeUndefined()
    expect(seen.Cleo.session.players).toEqual([
      { name: 'Anna', host: true, gamesWon: 1, counters: 1 },
      { name: 'Bo', host: false, gamesWon: 0, counters: 0 },
      { name: 'Cleo', host: false, gamesWon: 0, nextGame: true }
    ])
    expect(seen.Cleo).toMatchObject({ you: 2 })
    expect(seen.Cleo.watching).toBeUndefined()
    expect(seen.Cleo.session.observers).toBeUndefined()

    seen = await table.join('Dilan')
    expect(seen.Dilan).toMatchObject({ you: 3 })
    expect(seen.Dilan.watching).toBeUndefined()
    expect(seen.Anna.session.players[3]).toEqual({ name: 'Dilan', host: false, gamesWon: 0, nextGame: true })

    // They are players of the Session: one of them can become Host and start the next Game.
    await table.leave('Anna')
    seen = await table.leave('Bo')
    seen = await table.act('Cleo', { type: 'play-again' })
    expect(seen.Cleo.session.players).toEqual([
      { name: 'Cleo', host: true, gamesWon: 0 },
      { name: 'Dilan', host: false, gamesWon: 0 }
    ])
    seen = await table.act('Cleo', { type: 'start', counters: 4 })
    expect(countersOf(seen.Dilan.session)).toEqual([4, 4])
  })

  test('a removed player told why they are not in a Game that is over is in the next one', async () => {
    const table = await openTable([FIVE_ACES, FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'], counters: 1 })
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 6))
    const bo = await table.leave('Bo')
    await table.act('Anna', remove('Bo'))
    await table.act('Cleo', roll)
    await table.act('Cleo', announce('Five of a kind', 6))
    await table.act('Anna', challenge)

    const again = await table.server.connect()
    const answer = await again.open(table.code, bo.key)
    expect(answer).toMatchObject({ type: 'session', you: 3, removed: true })
    expect(answer.session.players[3]).toMatchObject({ name: 'Bo', nextGame: true })
  })

  test('a removed player who comes back again and again is always let in, and takes a free seat last in play order', async () => {
    const table = await openTable(Array(80).fill(FIVE_ACES), { names: ['Anna', 'Bo', 'Cleo', 'Dilan'] })
    let seen = await table.act('Anna', roll)
    seen = await table.act('Anna', announce('One pair', 6))
    // Each time, the player whose Turn it is leaves and is removed, which cancels the Round
    // and seats the one removed the time before. Then they come back to watch.
    for (let cycle = 0; cycle < 20;) {
      const { session } = seen.Anna
      const { turn, seated = [], order = session.players.map((_, place) => place) } = session.game
      // Those seated are last in play order, and the seats never grow beyond the opening
      // players and eleven more.
      if (seated.length) expect(order.slice(-seated.length)).toEqual(seated)
      expect(session.players.length).toBeLessThanOrEqual(4 + 11)
      const name = session.players[turn].name
      if (name === 'Anna') {
        await table.act('Anna', roll)
        seen = await table.act('Anna', announce('One pair', 6))
        continue
      }
      const { key } = await table.leave(name)
      seen = await table.act('Anna', remove(name))
      const again = await table.server.connect()
      const answer = await again.open(table.code, key)
      expect(answer).toMatchObject({ type: 'session', you: null, watching: { removed: true } })
      seen = Object.fromEntries(await Promise.all(Object.entries(table.phones).map(async ([other, phone]) => [other, await phone.next('session')])))
      table.phones[name] = again
      cycle++
    }

    // There is still a place for others, up to eight people.
    const { session } = seen.Anna
    expect(session.game.phase).not.toBe('over')
    const people = session.players.filter(player => !player.removed).length + (session.observers?.length ?? 0)
    for (const name of ['Zoe', 'Yan', 'Xia', 'Wim', 'Val', 'Uma', 'Tom', 'Sam'].slice(0, 8 - people)) {
      seen = await table.join(name)
      expect(seen[name]).toMatchObject({ type: 'session', you: null })
    }
  })
})

describe('a newcomer in the seat of a removed player', () => {
  // Anna and Bo start. Cleo and Dilan are seated after the first Challenge. Cleo is removed
  // on her Turn, and Eve, who joined since, takes her seat at the next Challenge: last in
  // play order, after Dilan, though her seat comes before his.
  async function eveInCleosSeat () {
    const table = await openTable([FIVE_ACES, FIVE_ACES, FIVE_ACES, FIVE_ACES, FIVE_NINES, FIVE_ACES, FIVE_NINES], { names: ['Anna', 'Bo'] })
    await table.join('Cleo')
    await table.join('Dilan')
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 6))
    await table.act('Bo', challenge)
    await table.leave('Cleo')
    await table.act('Bo', roll)
    await table.act('Bo', announce('One pair', 6))
    await table.act('Anna', remove('Cleo'))
    await table.join('Eve')
    await table.act('Dilan', roll)
    await table.act('Dilan', announce('One pair', 6))
    const seen = await table.act('Anna', challenge)
    expect(names(seen.Eve.session)).toEqual(['Anna', 'Bo', 'Eve', 'Dilan'])
    expect(seen.Eve.session.game).toMatchObject({ order: [0, 1, 3, 2], seated: [2] })
    return table
  }

  test('the Host role passes in play order', async () => {
    const table = await eveInCleosSeat()
    await table.leave('Anna')
    expect(table.seen.Eve.session.players.find(player => player.host).name).toBe('Bo')
    // Dilan comes after Bo in play order, though Eve's seat comes before his.
    await table.leave('Bo')
    for (const { session } of Object.values(table.seen)) {
      expect(session.players.find(player => player.host).name).toBe('Dilan')
    }
  })

  test('the scoreboard and "Play again" keep play order', async () => {
    const table = await eveInCleosSeat()
    await table.leave('Anna')
    await table.leave('Bo')
    await table.act('Dilan', remove('Anna'))
    await table.act('Dilan', remove('Bo'))
    await table.act('Dilan', roll)
    await table.act('Dilan', announce('Five of a kind', 6))
    await table.act('Eve', challenge)
    await table.act('Eve', roll)
    await table.act('Eve', announce('Five of a kind', 6))
    let seen = await table.act('Dilan', challenge)
    expect(seen.Dilan.session.game.winner).toBe(3)

    seen = await table.act('Dilan', { type: 'play-again' })
    for (const { session } of Object.values(seen)) {
      expect(session.players).toEqual([
        { name: 'Dilan', host: true, gamesWon: 1 },
        { name: 'Eve', host: false, gamesWon: 0 }
      ])
    }
    seen = await table.act('Dilan', { type: 'start', counters: 2 })
    expect(names(seen.Eve.session)).toEqual(['Dilan', 'Eve'])
    expect(seen.Eve.session.game.turn).toBe(0)
  })
})

test('a newcomer does not take the seat of a removed player that the last Challenge names', async () => {
  const table = await openTable([FIVE_ACES, FIVE_NINES], { names: ['Anna', 'Bo'] })
  await table.join('Cleo')
  await table.join('Dilan')
  await table.act('Anna', roll)
  await table.act('Anna', announce('One pair', 6))
  await table.act('Bo', challenge)
  await table.act('Bo', roll)
  await table.act('Bo', announce('One pair', 1))
  await table.act('Cleo', accept)
  await table.act('Cleo', announce('Five of a kind', 6))
  // Cleo's Announcement was false: she loses to Dilan, who starts the next Round.
  let seen = await table.act('Dilan', challenge)
  expect(seen.Anna.session.game).toMatchObject({ turn: 3, result: { challenger: 3, loser: 2 } })

  // Before he rolls, Cleo is removed, Eve joins, and Dilan is removed, which cancels the Round.
  await table.leave('Cleo')
  await table.act('Anna', remove('Cleo'))
  await table.join('Eve')
  await table.leave('Dilan')
  seen = await table.act('Anna', remove('Dilan'))

  const { session } = seen.Eve
  expect(session.game).toMatchObject({ cancelled: 3, seated: [4], result: { announcement: { player: 2 }, challenger: 3, loser: 2 } })
  expect(names(session)).toEqual(['Anna', 'Bo', 'Cleo', 'Dilan', 'Eve'])
  expect(session.players[2]).toMatchObject({ name: 'Cleo', removed: true })
  expect(seen.Eve.you).toBe(4)
})
