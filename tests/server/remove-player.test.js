import { describe, expect, test } from 'vitest'
import { accept, announce, challenge, FIVE_ACES, FIVE_NINES, openRoll, roll, startGame } from './game-table.js'

const FOUR = ['Anna', 'Bo', 'Cleo', 'Dilan']

const remove = name => ({ type: 'remove', name })
const countersOf = session => session.players.map(({ counters }) => counters)
const names = session => session.players.map(player => player.name)

// A Game at a table where players can leave. `phones` has only those who are connected,
// by name. Every action resolves with what each of them received.
async function openTable (throws, options) {
  const { server, code, devices } = await startGame(throws, options)
  const { names: players = ['Anna', 'Bo', 'Cleo'] } = options ?? {}
  const phones = Object.fromEntries(devices.map((device, player) => [players[player], device]))
  const everyone = async () => Object.fromEntries(await Promise.all(
    Object.entries(phones).map(async ([name, device]) => [name, (await device.next('session')).session])
  ))
  return {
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
    async refused (name, message) {
      phones[name].send(message)
      const answer = await phones[name].next()
      expect(answer.type).toBe('error')
      return answer.reason
    }
  }
}

// The waiting list after a Game that Anna won, with everyone who is connected.
async function playAgain (table) {
  await table.act('Anna', roll)
  await table.act('Anna', announce('Five of a kind', 6))
  await table.act('Bo', challenge)
  return table.act('Anna', { type: 'play-again' })
}

describe('who can be removed', () => {
  test('only the Host can remove a player, and only one who is disconnected', async () => {
    const table = await openTable([])

    expect(await table.refused('Anna', remove('Bo'))).toBe('player-connected')
    expect(await table.refused('Anna', remove('Anna'))).toBe('player-connected')
    expect(await table.refused('Anna', remove('Nobody'))).toBe('unknown-player')
    await table.leave('Bo')
    expect(await table.refused('Cleo', remove('Bo'))).toBe('host-required')

    const { Cleo: session } = await table.act('Anna', remove('Bo'))

    expect(session.players[1]).toMatchObject({ name: 'Bo', removed: true, counters: 0 })
    expect(session.players[1]).not.toHaveProperty('disconnected')
    expect(await table.refused('Anna', remove('Bo'))).toBe('unknown-player')
  })

  test('a device without a seat cannot remove anyone, and a malformed request is refused', async () => {
    const table = await openTable([])
    await table.leave('Bo')
    const stranger = await table.server.connect()
    stranger.send(remove('Bo'))
    expect(await stranger.next()).toMatchObject({ type: 'error', reason: 'host-required' })

    for (const message of [{ type: 'remove' }, remove(1), remove(null), { ...remove('Bo'), player: 1 }]) {
      expect(await table.refused('Anna', message)).toBe('bad-request')
    }
  })

  test('the player who became Host can remove the one who was', async () => {
    const table = await openTable([FIVE_NINES])
    await table.leave('Anna')

    const { Bo: session } = await table.act('Bo', remove('Anna'))

    expect(session.players.map(player => player.host)).toEqual([false, true, false])
    expect(session.game).toMatchObject({ turn: 1, phase: 'roll' })
  })
})

describe('in the waiting list', () => {
  test('the player disappears, and can join again as new with the same name', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const cleo = await table.server.connect()
    await cleo.join(table.code, 'Cleo')
    await Promise.all(Object.values(table.phones).map(device => device.next('session')))
    table.phones.Cleo = cleo
    const key = await table.leave('Bo')

    const received = await table.act('Anna', remove('Bo'))

    for (const session of Object.values(received)) expect(names(session)).toEqual(['Anna', 'Cleo'])
    const bo = await table.server.connect()
    expect(await bo.open(table.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
    expect(names(await bo.join(table.code, 'Bo'))).toEqual(['Anna', 'Cleo', 'Bo'])
    expect((await cleo.next('session')).you).toBe(1)
  })
})

describe('the key of a seat that was taken away', () => {
  // A page sends its Join again when the answer was lost, and one can also arrive late.
  async function expectNoSeatWith (table, key) {
    const device = await table.server.connect()
    const join = { type: 'join', code: table.code, name: 'Cleo', opening: 1000000 }
    device.send({ ...join, key, keys: [key] })
    expect(await device.next()).toEqual({ type: 'invited', removed: true, takenAway: [key] })
    // The page forgets that key once it is told. A new Join that got lost is then sent again.
    device.send({ type: 'open', code: table.code, keys: ['c'.repeat(22)], opening: 1000000 })
    expect(await device.next()).toEqual({ type: 'invited' })

    // Joining again on purpose gives a new seat, also with that key among the browser's.
    device.send({ ...join, key: 'c'.repeat(22), keys: [key] })
    expect((await device.next()).session.players.at(-1).name).toBe('Cleo')
  }

  // A page whose Join got no answer opens the Session with the keys that Join had, and those
  // the browser saved since. It sends the Join again only if it is not told of a removal,
  // and forgets only the keys whose seats were taken away.
  async function expectToldWith (table, keys, takenAway) {
    const page = await table.server.connect()
    page.send({ type: 'open', code: table.code, keys, opening: 1 })
    expect(await page.next()).toEqual({ type: 'invited', removed: true, takenAway })
  }

  test('gives no seat after a removal during a Game, and a new key does', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1 })
    const key = await table.leave('Cleo')
    await table.act('Anna', remove('Cleo'))
    await playAgain(table)

    await expectNoSeatWith(table, key)
  })

  test('gives no seat after a removal from the waiting list', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    await expectNoSeatWith(table, key)
  })

  test('tells a page whose Join gave the player their seat back, and got no answer', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    const proposed = 'b'.repeat(22)
    const bo = await table.server.connect()
    bo.send({ type: 'join', code: table.code, name: 'Bo', key: proposed, keys: [proposed, key], opening: 1000000 })
    expect(await bo.next()).toMatchObject({ type: 'session', you: 1, key })
    await table.phones.Anna.next('session')
    // Only the key of the seat opens it.
    expect(await (await table.server.connect()).open(table.code, proposed)).toEqual({ type: 'invited' })
    table.phones.Bo = bo
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    await expectToldWith(table, [proposed, key], [key])
  })

  test('tells a page whose Join never arrived, when another tab got the seat back after it and was removed', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    // The Join of the first tab is lost on the way. The second tab has its key too.
    const [first, second] = ['p'.repeat(22), 'q'.repeat(22)]
    const tab = await table.server.connect()
    tab.send({ type: 'join', code: table.code, name: 'Bo', key: second, keys: [second, first, key], opening: 2000000 })
    expect(await tab.next()).toMatchObject({ type: 'session', you: 1, key })
    await table.phones.Anna.next('session')
    table.phones.Bo = tab
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    await expectToldWith(table, [first, key], [key])
  })

  test('tells a page whose Join never arrived, when another tab got a new seat after it and was removed', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))
    // This browser has no seat now, and both tabs join as new.
    const [first, second] = ['p'.repeat(22), 'q'.repeat(22)]
    const tab = await table.server.connect()
    tab.send({ type: 'join', code: table.code, name: 'Bo', key: second, keys: [second, first], opening: 2000000 })
    expect(await tab.next()).toMatchObject({ type: 'session', you: 1, key: second })
    await table.phones.Anna.next('session')
    table.phones.Bo = tab
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    // The browser saved the key of the second tab's seat, so the first tab opens with it.
    await expectToldWith(table, [first, second], [second])
  })

  test('tells a page whose Join gave the seat back, however many Joins of other pages did so after it', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    const proposed = Array.from({ length: 11 }, (_, page) => String(page).padStart(22, 'k'))
    for (const [page, mine] of proposed.entries()) {
      const tab = await table.server.connect()
      tab.send({ type: 'join', code: table.code, name: 'Bo', key: mine, keys: [mine, key], opening: 1000000 + page })
      expect(await tab.next()).toMatchObject({ type: 'session', you: 1, key })
      await table.phones.Anna.next('session')
      table.phones.Bo = tab
      await table.leave('Bo')
    }
    await table.act('Anna', remove('Bo'))

    await expectToldWith(table, [proposed[0], key], [key])
    await expectToldWith(table, [...proposed, key], [key])
  })

  test('a Join with the key of a seat that was taken away is told of every key it has whose seat was', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const before = await table.leave('Bo')
    await table.act('Anna', remove('Bo'))
    const again = 'r'.repeat(22)
    const bo = await table.server.connect()
    bo.send({ type: 'join', code: table.code, name: 'Bo', key: again, keys: [again, before], opening: 2000000 })
    expect(await bo.next()).toMatchObject({ type: 'session', you: 1, key: again })
    await table.phones.Anna.next('session')
    table.phones.Bo = bo
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    // That browser's page had not heard of the second removal, and joins again.
    const page = await table.server.connect()
    const other = 's'.repeat(22)
    page.send({ type: 'join', code: table.code, name: 'Bo', key: again, keys: [again, before, other], opening: 3000000 })
    expect(await page.next()).toEqual({ type: 'invited', removed: true, takenAway: [again, before] })
  })

  test('a Join that does not get the seat does not tie its key to it', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    const bo = await table.server.connect()
    expect(await bo.open(table.code, key)).toMatchObject({ type: 'session', you: 1 })
    await table.phones.Anna.next('session')
    table.phones.Bo = bo
    // An earlier page of that browser leaves the seat to the later one.
    const earlier = await table.server.connect()
    const proposed = 'e'.repeat(22)
    earlier.send({ type: 'join', code: table.code, name: 'Bo', key: proposed, keys: [proposed, key], opening: 1 })
    expect(await earlier.next()).toEqual({ type: 'replaced' })
    await table.leave('Bo')
    await table.act('Anna', remove('Bo'))

    const cleo = await table.server.connect()
    cleo.send({ type: 'join', code: table.code, name: 'Cleo', key: proposed, keys: [proposed], opening: 1 })
    expect((await cleo.next()).session.players.map(player => player.name)).toEqual(['Anna', 'Cleo'])
  })

  // Accepted limitations in AGENTS.md: a Join that was lost or held up can still give a
  // removed player a seat that their page does not know about. The Host recovers.
  test.each([
    ['a tab whose Join was lost sends it again', () => ({ key: 'p'.repeat(22), keys: ['p'.repeat(22)] })],
    ['a Join with the key of the seat arrives late', key => ({ key: 'p'.repeat(22), keys: ['p'.repeat(22), key] })],
    ['a Join on purpose arrives late', key => ({ key: 'r'.repeat(22), keys: ['r'.repeat(22), key] })]
  ])('when %s, the Host removes the extra seat once it is disconnected, and the player joins again', async (_, keysOf) => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await playAgain(table)
    const key = await table.leave('Bo')
    await table.act('Anna', remove('Bo'))
    const extra = await table.server.connect()
    extra.send({ type: 'join', code: table.code, name: 'Bo', ...keysOf(key), opening: 3000000 })
    expect(names((await extra.next()).session)).toEqual(['Anna', 'Bo'])
    await table.phones.Anna.next('session')
    // A device without the key of the delayed Join, as a page that forgot it or joined under
    // another name before it arrived: it cannot join as Bo while that seat is there.
    const bo = await table.server.connect()
    const again = { type: 'join', code: table.code, name: 'Bo', key: 's'.repeat(22), keys: ['s'.repeat(22)], opening: 4000000 }
    bo.send(again)
    expect(await bo.next()).toMatchObject({ type: 'error', reason: 'name-taken' })
    table.phones.Bo = extra
    expect(await table.refused('Anna', remove('Bo'))).toBe('player-connected')

    await table.leave('Bo')
    expect(names((await table.act('Anna', remove('Bo'))).Anna)).toEqual(['Anna'])
    bo.send(again)
    expect(await bo.next()).toMatchObject({ type: 'session', you: 1, key: 's'.repeat(22) })
  })

  test('gives no seat after "Play again" left the player out', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1, names: ['Anna', 'Bo'] })
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    const key = await table.leave('Bo')
    await table.act('Anna', { type: 'play-again' })

    await expectNoSeatWith(table, key)
  })
})

describe('in a Game', () => {
  test('removing the player whose Turn it is cancels the Round, and the next player starts a new one', async () => {
    const table = await openTable([FIVE_NINES, [4], FIVE_ACES], { names: FOUR })
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 2))
    await table.act('Bo', accept)
    await table.act('Bo', openRoll(0))
    await table.leave('Bo')

    const received = await table.act('Anna', remove('Bo'))

    for (const session of Object.values(received)) {
      expect(countersOf(session)).toEqual([3, 0, 3, 3])
      expect(session.game).toEqual({ turn: 2, phase: 'roll', cancelled: 1, rollOff: session.game.rollOff })
    }
    const { Anna, Cleo } = await table.act('Cleo', roll)
    expect(Cleo.game).toMatchObject({ turn: 2, phase: 'announce', dice: FIVE_ACES })
    expect(Anna.game).not.toHaveProperty('dice')
    expect(Anna.game).not.toHaveProperty('cancelled')
    // Any Announcement is high enough again, and the Turn passes Bo by.
    await table.act('Cleo', announce('Highest single number', 1))
    await table.act('Dilan', accept)
    await table.act('Dilan', announce('One pair', 1))
    await table.act('Anna', accept)
    expect((await table.act('Anna', announce('One pair', 2))).Anna.game.turn).toBe(2)
  })

  test('also before they Accept', async () => {
    const table = await openTable([FIVE_NINES])
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 2))
    await table.leave('Bo')

    const { Anna, Cleo } = await table.act('Anna', remove('Bo'))

    expect(Cleo.game).toMatchObject({ turn: 2, phase: 'roll', cancelled: 1 })
    expect(countersOf(Cleo)).toEqual([3, 0, 3])
    for (const session of [Anna, Cleo]) {
      for (const gone of ['announcement', 'dice', 'openDice', 'rerolls']) expect(session.game).not.toHaveProperty(gone)
    }
  })

  test('removing the player whose Announcement awaits an answer cancels the Round', async () => {
    const table = await openTable([FIVE_NINES])
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 2))
    await table.act('Bo', accept)
    await table.act('Bo', announce('One pair', 3))
    await table.leave('Bo')

    const { Cleo: session } = await table.act('Anna', remove('Bo'))

    expect(session.game).toMatchObject({ turn: 2, phase: 'roll', cancelled: 1 })
    expect(session.game).not.toHaveProperty('announcement')
    expect(countersOf(session)).toEqual([3, 0, 3])
  })

  test('the next player in order is found past the last one and those who are out', async () => {
    const table = await openTable([FIVE_ACES, FIVE_NINES], { names: FOUR, counters: 1 })
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    // Bo is out, so Cleo starts.
    await table.act('Bo', challenge)
    await table.act('Cleo', roll)
    await table.act('Cleo', announce('One pair', 2))
    await table.act('Dilan', accept)
    await table.leave('Dilan')

    expect((await table.act('Anna', remove('Dilan'))).Anna.game).toMatchObject({ turn: 0, phase: 'roll' })
  })

  test('removing anyone else leaves the Round running, also an earlier announcer', async () => {
    const table = await openTable([FIVE_NINES, [4]], { names: FOUR })
    await table.act('Anna', roll)
    await table.act('Anna', announce('One pair', 2))
    await table.act('Bo', accept)
    const { Bo: before } = await table.act('Bo', openRoll(0))
    await table.leave('Dilan')
    await table.leave('Anna')

    await table.act('Bo', remove('Dilan'))
    const { Bo: session } = await table.act('Bo', remove('Anna'))

    expect(session.game).toEqual(before.game)
    expect(countersOf(session)).toEqual([0, 3, 3, 0])
    expect(await table.refused('Bo', announce('One pair', 1))).toBe('announcement-too-low')
    await table.act('Bo', announce('One pair', 3))
    await table.act('Cleo', accept)
    // Nobody but Bo and Cleo is left to take the Turn.
    expect((await table.act('Cleo', announce('One pair', 4))).Bo.game.turn).toBe(1)
  })

  test('also before the first roll of the Game', async () => {
    const table = await openTable([])
    await table.leave('Anna')

    const { Cleo: session } = await table.act('Bo', remove('Anna'))

    expect(session.game).toEqual({ turn: 1, phase: 'roll', cancelled: 0, rollOff: session.game.rollOff })
    expect(countersOf(session)).toEqual([0, 3, 3])
  })

  test('the result of the last Round stays when the next starter is removed', async () => {
    const table = await openTable([FIVE_ACES])
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    const { Anna: before } = await table.act('Bo', challenge)
    await table.leave('Bo')

    const { Anna: session } = await table.act('Anna', remove('Bo'))

    expect(session.game).toEqual({ ...before.game, turn: 2, cancelled: 1 })
    expect(countersOf(session)).toEqual([3, 0, 3])
  })

  test('a player who is already out can be removed', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1 })
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    const { Anna: before } = await table.act('Bo', challenge)
    const key = await table.leave('Bo')

    const { Anna: session } = await table.act('Anna', remove('Bo'))

    expect(session.game).toEqual(before.game)
    expect(session.game.result).toMatchObject({ loser: 1, out: true })
    expect(await (await table.server.connect()).open(table.code, key)).toMatchObject({
      type: 'session', you: null, watching: { place: 0, removed: true }
    })
  })

  test.each([
    ['on their Turn', [announce('One pair', 2)], { cancelled: 1 }],
    ['during the Turn of the other', [], { cancelled: 1 }]
  ])('the last player with Counters wins when the only other one is removed: %s', async (_, messages, game) => {
    const table = await openTable([FIVE_NINES], { names: ['Anna', 'Bo'] })
    await table.act('Anna', roll)
    for (const message of messages) await table.act('Anna', message)
    await table.leave('Bo')

    const { Anna: session } = await table.act('Anna', remove('Bo'))

    expect(session.game).toEqual({ turn: null, phase: 'over', winner: 0, rollOff: session.game.rollOff, ...game })
    expect(session.players.map(({ gamesWon }) => gamesWon)).toEqual([1, 0])
    expect(await table.refused('Anna', roll)).toBe('not-your-turn')
  })

  test('once the Game is over nobody is removed, and the win counts once', async () => {
    const table = await openTable([])
    await table.leave('Bo')
    await table.leave('Cleo')
    await table.act('Anna', remove('Bo'))
    const { Anna: over } = await table.act('Anna', remove('Cleo'))
    expect(over.game).toMatchObject({ phase: 'over', winner: 0 })
    expect(over.players[0].gamesWon).toBe(1)

    expect(await table.refused('Anna', remove('Cleo'))).toBe('unknown-player')
    const { Anna: session } = await table.act('Anna', { type: 'play-again' })
    expect(session.players).toEqual([{ name: 'Anna', host: true, gamesWon: 1 }])
  })

  test('a player who disconnects after the Game is left for "Play again"', async () => {
    const table = await openTable([FIVE_ACES], { names: ['Anna', 'Bo'], counters: 1 })
    await table.act('Anna', roll)
    await table.act('Anna', announce('Five of a kind', 6))
    await table.act('Bo', challenge)
    await table.leave('Bo')

    expect(await table.refused('Anna', remove('Bo'))).toBe('game-over')
  })

  test('a removed player watches the rest of that Game, and plays in the next after "Play again"', async () => {
    const table = await openTable([FIVE_ACES], { counters: 1 })
    const key = await table.leave('Cleo')
    await table.act('Anna', remove('Cleo'))
    const cleo = await table.server.connect()

    const watching = await cleo.open(table.code, key)
    expect(watching).toMatchObject({ type: 'session', you: null, watching: { place: 0, removed: true } })
    expect(names(watching.session)).toEqual(['Anna', 'Bo', 'Cleo'])
    expect(watching.session.observers).toEqual([{ name: 'Cleo' }])
    await Promise.all([table.phones.Anna.next('session'), table.phones.Bo.next('session')])

    await playAgain(table)
    let view
    do view = await cleo.next('session')
    while (view.session.game)
    const { session, you } = view
    expect(names(session)).toEqual(['Anna', 'Bo', 'Cleo'])
    expect(you).toBe(2)
    expect(session.players[2]).toEqual({ name: 'Cleo', host: false, gamesWon: 0 })
  })
})
