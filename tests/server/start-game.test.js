import { afterEach, expect, test } from 'vitest'
import { startGameServer } from './player-device.js'

let server

afterEach(async () => { await server?.stop() })

async function openSession (hands, names = ['Anna', 'Bo']) {
  const dice = hands.flat()[Symbol.iterator]()
  server = await startGameServer({
    rollDie () {
      const { value, done } = dice.next()
      if (done) throw new Error('The roll-off used more dice than expected.')
      return value
    }
  })
  const host = await server.connect()
  const { code } = await host.create(names[0])
  const players = [host]
  for (const name of names.slice(1)) {
    const guest = await server.connect()
    await guest.join(code, name)
    await Promise.all(players.map(player => player.next('session')))
    players.push(guest)
  }
  return { code, players }
}

test('the Host starts a Game and every device sees the Counters, play order and first Turn', async () => {
  const annaDice = [1, 1, 1, 2, 3]
  const boDice = [1, 2, 3, 4, 5]
  const { code, players: [anna, bo] } = await openSession([annaDice, boDice])

  anna.send({ type: 'start', counters: 10 })

  const session = {
    code,
    players: [
      { name: 'Anna', host: true, gamesWon: 0, counters: 10 },
      { name: 'Bo', host: false, gamesWon: 0, counters: 10 }
    ],
    startingCounters: 10,
    game: {
      turn: 1,
      phase: 'roll',
      rollOff: [[
        { player: 0, dice: annaDice, hand: 'Three of a kind' },
        { player: 1, dice: boDice, hand: 'Low straight' }
      ]]
    }
  }
  expect(await anna.next()).toEqual({ type: 'session', session, you: 0, key: anna.key })
  expect(await bo.next()).toEqual({ type: 'session', session, you: 1, key: bo.key })
})

test('a device without a seat and a guest cannot start the Game', async () => {
  const { players: [host, guest] } = await openSession([[1, 1, 1, 1, 1], [6, 6, 6, 6, 6]])
  const stranger = await server.connect()

  for (const device of [stranger, guest]) {
    device.send({ type: 'start', counters: 3 })
    expect(await device.next()).toMatchObject({ type: 'error', reason: 'host-required' })
  }

  host.send({ type: 'start', counters: 3 })
  expect(await guest.next()).toMatchObject({ type: 'session', session: { game: { turn: 1 } } })
})

test('the Host cannot start with only one player', async () => {
  const { code, players: [host] } = await openSession([], ['Anna'])

  host.send({ type: 'start', counters: 3 })
  expect(await host.next()).toMatchObject({ type: 'error', reason: 'too-few-players' })

  const guest = await server.connect()
  expect((await guest.join(code, 'Bo')).game).toBeUndefined()
})

test('starting again is refused, and someone joining a Game in progress watches it', async () => {
  const { code, players: [host] } = await openSession([[1, 1, 1, 1, 1], [6, 6, 6, 6, 6]])
  host.send({ type: 'start', counters: 1 })
  expect(await host.next()).toMatchObject({ type: 'session', session: { players: [{ counters: 1 }, { counters: 1 }] } })

  host.send({ type: 'start', counters: 10 })
  expect(await host.next()).toMatchObject({ type: 'error', reason: 'game-in-progress' })

  const latecomer = await server.connect()
  latecomer.send({ type: 'join', code, name: 'Cleo' })
  expect(await latecomer.next()).toMatchObject({ type: 'session', you: null, watching: { place: 0 } })
})

test('invalid starting Counters are refused without starting the Game', async () => {
  const { players: [host, guest] } = await openSession([[1, 1, 1, 1, 1], [6, 6, 6, 6, 6]])

  for (const counters of [undefined, null, false, '3', {}, [], -1, 0, 1.5, 11]) {
    host.send({ type: 'start', counters })
    expect(await host.next()).toMatchObject({ type: 'error', reason: 'invalid-counters' })
  }

  host.send({ type: 'start', counters: 1 })
  expect(await guest.next()).toMatchObject({ type: 'session', session: { players: [{ counters: 1 }, { counters: 1 }] } })
})

test('a start message cannot supply dice, change the first Turn or target another Session', async () => {
  const annaDice = [1, 1, 1, 1, 1]
  const boDice = [6, 6, 6, 6, 6]
  const { players: [host, guest] } = await openSession([annaDice, boDice])

  for (const extra of [{ dice: [boDice, annaDice] }, { turn: 0 }, { code: 'ABCDE' }]) {
    host.send({ type: 'start', counters: 3, ...extra })
    expect(await host.next()).toMatchObject({ type: 'error', reason: 'bad-request' })
  }

  host.send({ type: 'start', counters: 3 })
  expect(await guest.next()).toMatchObject({
    type: 'session',
    session: { game: { turn: 1, rollOff: [[{ dice: annaDice }, { dice: boDice }]] } }
  })
})

test('all devices see every roll and only the players still tied for highest roll again', async () => {
  const first = [[6, 6, 4, 4, 1], [1, 1, 2, 3, 5], [2, 4, 4, 6, 6], [4, 3, 2, 1, 1]]
  const second = [[1, 2, 3, 4, 5], [5, 3, 1, 2, 4]]
  const third = [[5, 5, 5, 2, 2], [6, 6, 6, 1, 1]]
  const { players } = await openSession([...first, ...second, ...third], ['Anna', 'Bo', 'Cleo', 'Dilan'])

  players[0].send({ type: 'start', counters: 3 })

  for (const [you, device] of players.entries()) {
    expect(await device.next()).toMatchObject({
      type: 'session',
      you,
      session: {
        game: {
          turn: 2,
          rollOff: [
            [
              { player: 0, dice: first[0], hand: 'Two pair' },
              { player: 1, dice: first[1], hand: 'One pair' },
              { player: 2, dice: first[2], hand: 'Two pair' },
              { player: 3, dice: first[3], hand: 'One pair' }
            ],
            [
              { player: 0, dice: second[0], hand: 'Low straight' },
              { player: 2, dice: second[1], hand: 'Low straight' }
            ],
            [
              { player: 0, dice: third[0], hand: 'Full house' },
              { player: 2, dice: third[1], hand: 'Full house' }
            ]
          ]
        }
      }
    })
  }
})

test.each([
  ['Five of a kind', [1, 1, 1, 1, 1], 'Four of a kind', [6, 6, 6, 6, 5]],
  ['Four of a kind', [1, 1, 1, 1, 2], 'Full house', [6, 6, 6, 5, 5]],
  ['Full house', [1, 1, 1, 2, 2], 'High straight', [6, 5, 4, 3, 2]],
  ['High straight', [2, 3, 4, 5, 6], 'Low straight', [1, 2, 3, 4, 5]],
  ['Low straight', [1, 2, 3, 4, 5], 'Three of a kind', [6, 6, 6, 5, 4]],
  ['Three of a kind', [1, 1, 1, 2, 3], 'Two pair', [6, 6, 5, 5, 4]],
  ['Two pair', [1, 1, 2, 2, 3], 'One pair', [6, 6, 5, 4, 3]],
  ['One pair', [1, 1, 2, 3, 4], 'Highest single number', [1, 2, 3, 4, 6]]
])('%s (%j) ranks higher than %s (%j)', async (higherType, higher, lowerType, lower) => {
  const { players: [host] } = await openSession([lower, higher])

  host.send({ type: 'start', counters: 3 })

  expect(await host.next()).toMatchObject({
    type: 'session',
    session: { game: { turn: 1, rollOff: [[{ hand: lowerType }, { hand: higherType }]] } }
  })
})

test.each([
  ['five of a kind by its face', [3, 3, 3, 3, 3], [2, 2, 2, 2, 2]],
  ['four of a kind by its face', [3, 3, 3, 3, 1], [2, 2, 2, 2, 6]],
  ['full house by the three first', [3, 3, 3, 1, 1], [2, 2, 2, 6, 6]],
  ['full house by the pair when the three ties', [3, 3, 3, 6, 6], [3, 3, 3, 4, 4]],
  ['three of a kind by its face', [3, 3, 3, 1, 2], [2, 2, 2, 5, 6]],
  ['two pair by the higher pair first', [5, 5, 1, 1, 2], [4, 4, 3, 3, 6]],
  ['two pair by the lower pair when the higher pair ties', [5, 5, 3, 3, 1], [5, 5, 2, 2, 6]],
  ['one pair by its face', [3, 3, 1, 2, 4], [2, 2, 4, 5, 6]]
])('the roll-off ranks %s', async (_comparison, higher, lower) => {
  const { players: [host] } = await openSession([lower, higher])

  host.send({ type: 'start', counters: 3 })

  expect(await host.next()).toMatchObject({ type: 'session', session: { game: { turn: 1 } } })
})

test.each([
  ['five of a kind', [4, 4, 4, 4, 4], [4, 4, 4, 4, 4]],
  ['four of a kind', [3, 3, 3, 3, 6], [1, 3, 3, 3, 3]],
  ['full house', [4, 4, 4, 6, 6], [6, 4, 6, 4, 4]],
  ['three of a kind', [3, 3, 3, 4, 6], [1, 2, 3, 3, 3]],
  ['two pair', [4, 4, 3, 3, 6], [1, 3, 3, 4, 4]],
  ['one pair', [3, 3, 4, 5, 6], [1, 2, 3, 3, 4]],
  ['highest single number', [1, 3, 4, 5, 6], [1, 2, 3, 4, 6]],
  ['high straight', [6, 5, 4, 3, 2], [2, 3, 4, 5, 6]],
  ['low straight', [5, 4, 3, 2, 1], [1, 2, 3, 4, 5]]
])('the roll-off rolls again for equivalent Hands of type %s', async (_type, first, second) => {
  const { players: [host] } = await openSession([first, second, [2, 2, 2, 2, 2], [3, 3, 3, 3, 3]])

  host.send({ type: 'start', counters: 3 })

  expect(await host.next()).toMatchObject({
    type: 'session',
    session: { game: { turn: 1, rollOff: [[{ dice: first }, { dice: second }], [{ player: 0 }, { player: 1 }]] } }
  })
})
