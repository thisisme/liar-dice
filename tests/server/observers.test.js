import { describe, expect, onTestFinished, test } from 'vitest'
import { accept, announce, challenge, FIVE_ACES, FIVE_NINES, hiddenRoll, openRoll, roll, startGame } from './game-table.js'
import { startGameServer } from './player-device.js'

const remove = name => ({ type: 'remove', name })
const playAgain = { type: 'play-again' }
const names = session => session.players.map(player => player.name)
const join = (code, name, more) => ({ type: 'join', code, name, ...more })

// The next Session view this device gets for which `check` holds.
async function until (device, check) {
  for (;;) {
    const view = await device.next('session')
    if (check(view)) return view
  }
}

// A Game of Anna, Bo and Cleo, where Anna starts, and someone who joins it while it runs.
// Resolves with what the newcomer and each player received.
async function watchGame (game, name = 'Dilan') {
  const device = await game.server.connect()
  device.send(join(game.code, name))
  const [watching, ...views] = await Promise.all([device.next(), ...game.devices.map(phone => phone.next('session'))])
  return { device, watching, views }
}

describe('joining a Game in progress', () => {
  test('a newcomer watches as an Observer, and every device names them', async () => {
    const game = await startGame([])
    const { watching, views } = await watchGame(game)

    expect(watching).toMatchObject({ type: 'session', you: null, watching: { place: 0 } })
    expect(watching.watching.removed).toBeUndefined()
    expect(typeof watching.key).toBe('string')
    expect(names(watching.session)).toEqual(['Anna', 'Bo', 'Cleo'])
    expect(watching.session.game).toMatchObject({ turn: 0, phase: 'roll' })
    for (const { session } of [watching, ...views]) expect(session.observers).toEqual([{ name: 'Dilan' }])
    // They do not join the scoreboard while they watch.
    expect(watching.session.players).toHaveLength(3)
  })

  test('an Observer never gets hidden dice, and cannot play', async () => {
    const game = await startGame([[2, 3, 4, 5, 6], [1, 1]])
    const { device: dilan } = await watchGame(game)
    const watch = async (player, message) => {
      game.devices[player].send(message)
      await Promise.all(game.devices.map(phone => phone.next('session')))
      return (await dilan.next('session')).session.game
    }

    let seen = await watch(0, roll)
    expect(seen).not.toHaveProperty('dice')
    seen = await watch(0, announce('One pair', 6))
    seen = await watch(1, accept)
    expect(seen).not.toHaveProperty('dice')
    seen = await watch(1, openRoll(0))
    expect(seen.openDice).toEqual([1])
    expect(seen).not.toHaveProperty('faceUp')
    seen = await watch(1, hiddenRoll(1))
    expect(seen.rerolls).toEqual([{ type: 'open', count: 1, faces: [1], number: 1 }, { type: 'hidden', count: 1, number: 2 }])
    expect(seen).not.toHaveProperty('dice')
    expect(seen).not.toHaveProperty('thrown')

    for (const message of [roll, accept, challenge, announce('Five of a kind', 6), openRoll(2)]) {
      dilan.send(message)
      expect(await dilan.next()).toMatchObject({ type: 'error', reason: 'not-your-turn' })
    }
    for (const message of [remove('Bo'), playAgain, { type: 'start', counters: 3 }]) {
      dilan.send(message)
      expect(await dilan.next()).toMatchObject({ type: 'error', reason: 'host-required' })
    }

    // The Challenge shows them the dice, as it does everyone.
    await watch(1, announce('Five of a kind', 6))
    seen = await watch(2, challenge)
    expect(seen.result.dice).toHaveLength(5)
  })

  test('an Observer who disconnects keeps watching when they come back', async () => {
    const game = await startGame([])
    const { device: dilan } = await watchGame(game)
    dilan.close()
    await dilan.closed()
    const [view] = await Promise.all(game.devices.map(phone => phone.next('session')))
    expect(view.session.observers).toEqual([{ name: 'Dilan', disconnected: true }])

    const again = await game.server.connect()
    expect(await again.open(game.code, dilan.key)).toMatchObject({ type: 'session', you: null, watching: { place: 0 } })
    const [back] = await Promise.all(game.devices.map(phone => phone.next('session')))
    expect(back.session.observers).toEqual([{ name: 'Dilan' }])
  })

  test('a name in use, by a player or an Observer, is refused, in any case', async () => {
    const game = await startGame([])
    await watchGame(game)
    const newcomer = await game.server.connect()
    for (const [name, taken] of [['bo', 'Bo'], ['DILAN', 'Dilan']]) {
      newcomer.send(join(game.code, name))
      expect(await newcomer.next()).toMatchObject({
        type: 'error',
        reason: 'name-taken',
        message: `Someone in this session is already called ${taken}. Choose another name.`
      })
    }
    newcomer.send(join(game.code, 'you'))
    expect(await newcomer.next()).toMatchObject({ type: 'error', reason: 'name-reserved' })
  })

  test('a malformed Join without a proposed key is refused, and the Game goes on for everyone', async () => {
    const game = await startGame([])
    const device = await game.server.connect()
    // A value that cannot be compared with a number throws if the server tries.
    const crafted = { valueOf: 1, toString: 1 }
    for (const more of [{ opening: crafted }, { opening: 'x' }, { opening: 1.5 }, { removedKeys: ['b'.repeat(22)] }]) {
      device.send(join(game.code, 'Dilan', more))
      expect(await device.next()).toMatchObject({ type: 'error', reason: 'bad-request' })
    }

    const { watching, views } = await watchGame(game)
    expect(watching).toMatchObject({ type: 'session', you: null })
    for (const { session } of views) expect(session.observers).toEqual([{ name: 'Dilan' }])
  })

  test('players and Observers together are never more than eight, and a removed player has no place', async () => {
    const game = await startGame([], { names: ['Anna', 'Bo', 'Cleo', 'Dilan', 'Ebba', 'Filip'] })
    await watchGame(game, 'Gunn')
    await watchGame(game, 'Hedda')
    const ines = await game.server.connect()
    ines.send(join(game.code, 'Ines'))
    expect(await ines.next()).toMatchObject({
      type: 'error',
      reason: 'session-full',
      message: 'This session already has eight people, counting those watching.'
    })

    const filip = game.devices.pop()
    filip.close()
    await filip.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    game.devices[0].send(remove('Filip'))
    await Promise.all(game.devices.map(phone => phone.next('session')))
    ines.send(join(game.code, 'Ines'))
    const { session } = await ines.next('session')
    expect(session.observers.map(({ name }) => name)).toEqual(['Gunn', 'Hedda', 'Ines'])
  })
})

// Anna, Bo and Cleo play with one Counter each. Cleo leaves and the Host removes her.
// Resolves with the key of the seat she had.
async function removeCleo (game) {
  const [anna, bo, cleo] = game.devices
  const key = cleo.key
  cleo.close()
  await cleo.closed()
  await Promise.all([anna.next('session'), bo.next('session')])
  anna.send(remove('Cleo'))
  await Promise.all([anna.next('session'), bo.next('session')])
  return key
}

describe('a removed player', () => {
  test('reopening the link watches the Game under their name, and is told why', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const cleo = await game.server.connect()

    const watching = await cleo.open(game.code, key)
    expect(watching).toMatchObject({ type: 'session', you: null, watching: { place: 0, removed: true } })
    expect(watching.session.observers).toEqual([{ name: 'Cleo' }])
    expect(watching.session.players[2]).toMatchObject({ name: 'Cleo', removed: true, counters: 0 })
    const [anna] = await Promise.all(game.devices.slice(0, 2).map(phone => phone.next('session')))
    expect(anna.session.observers).toEqual([{ name: 'Cleo' }])
    // Only Cleo is told why she watches.
    expect(anna.watching).toBeUndefined()

    // Reloading again keeps her watching, with the reason.
    const again = await game.server.connect()
    expect(await again.open(game.code, cleo.key)).toMatchObject({ watching: { place: 0, removed: true } })
  })

  test('joining by code in the same browser watches the Game, and is told why', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const cleo = await game.server.connect()

    cleo.send(join(game.code, 'Clea', { key: 'c'.repeat(22), keys: [key], opening: 1 }))
    const watching = await cleo.next()
    expect(watching).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
    expect(watching.session.observers).toEqual([{ name: 'Clea' }])
  })

  test('a held-up Join that makes them an Observer leaves them the key the browser kept', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    // Cleo's browser got her seat back with its key, so it no longer has the one it proposed
    // with a Join that is still on its way.
    const key = await removeCleo(game)
    const heldUp = await game.server.connect()
    heldUp.send(join(game.code, 'Cleo', { key: 'h'.repeat(22), keys: [key], opening: 1 }))
    expect((await heldUp.next()).key).toBe(key)
    heldUp.close()
    await heldUp.closed()

    const cleo = await game.server.connect()
    expect(await cleo.open(game.code, key, 2)).toMatchObject({ type: 'session', you: null, watching: { place: 0, removed: true } })
  })

  test('a device with a seat does not also watch by opening with a removed key', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const [anna] = game.devices
    anna.send({ type: 'open', code: game.code, keys: [key], opening: 99 })
    expect(await anna.next()).toMatchObject({ type: 'error', reason: 'already-joined' })

    // The removed player can still come back.
    const cleo = await game.server.connect()
    expect(await cleo.open(game.code, key)).toMatchObject({ watching: { place: 0, removed: true } })
  })

  test('a device with a seat in another Session does not watch by opening with a removed key', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const elsewhere = await game.server.connect()
    await elsewhere.create('Edith')
    elsewhere.send({ type: 'open', code: game.code, keys: [key], opening: 99 })
    expect(await elsewhere.next()).toMatchObject({ type: 'error', reason: 'already-joined' })
  })

  test('whose name a newcomer has taken since joins with another, and is told why', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const newcomer = await game.server.connect()
    newcomer.send(join(game.code, 'CLEO'))
    expect((await newcomer.next()).session.observers).toEqual([{ name: 'CLEO' }])

    const cleo = await game.server.connect()
    // The browser puts the key apart, where it can still get it a place to watch.
    expect(await cleo.open(game.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key], wasRemoved: true })
    cleo.send({ type: 'open', code: game.code, keys: [], removedKeys: [key], opening: 1 })
    expect(await cleo.next()).toEqual({ type: 'invited', wasRemoved: true })
    cleo.send(join(game.code, 'Cleo', { key: 'c'.repeat(22), keys: [], removedKeys: [key], opening: 1 }))
    expect(await cleo.next()).toMatchObject({ type: 'error', reason: 'name-taken' })
    cleo.send(join(game.code, 'Clea', { key: 'c'.repeat(22), keys: [], removedKeys: [key], opening: 1 }))
    const watching = await cleo.next()
    expect(watching).toMatchObject({ type: 'session', you: null, watching: { place: 1, removed: true } })
    expect(watching.session.observers).toEqual([{ name: 'CLEO' }, { name: 'Clea' }])
  })

  test('removed before "Play again" is no longer told why in the next Game', async () => {
    const game = await startGame([FIVE_ACES, FIVE_ACES, FIVE_NINES], { counters: 1 })
    const key = await removeCleo(game)
    const [anna, bo] = game.devices
    for (const [device, message] of [[anna, roll], [anna, announce('Five of a kind', 6)], [bo, challenge], [anna, playAgain]]) {
      device.send(message)
      await Promise.all([anna.next('session'), bo.next('session')])
    }
    anna.send({ type: 'start', counters: 1 })
    await until(bo, ({ session }) => session.game)

    const cleo = await game.server.connect()
    expect(await cleo.open(game.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
    cleo.send(join(game.code, 'Cleo', { key: 'c'.repeat(22), keys: [], opening: 1 }))
    const watching = await cleo.next()
    expect(watching.watching).toEqual({ place: 0 })
  })
})

// Anna, Bo and Cleo in the waiting list, Anna the Host. Each throw of five dice, the roll-off
// first, comes from `throws`.
async function waitingList (throws) {
  const dice = throws.flat()
  const server = await startGameServer({ rollDie: () => dice.shift() })
  onTestFinished(() => server.stop())
  const devices = [await server.connect()]
  const { code } = await devices[0].create('Anna')
  for (const name of ['Bo', 'Cleo']) {
    const device = await server.connect()
    await device.join(code, name)
    await Promise.all(devices.map(other => other.next('session')))
    devices.push(device)
  }
  return { server, code, devices }
}

describe('a player removed from the waiting list', () => {
  // The Host removes Cleo from the waiting list and starts the Game with Anna and Bo.
  async function removeCleoAndStart () {
    const table = await waitingList([FIVE_ACES, FIVE_NINES])
    const key = await removeCleo(table)
    const [anna, bo] = table.devices
    anna.send({ type: 'start', counters: 1 })
    await Promise.all([until(anna, ({ session }) => session.game), until(bo, ({ session }) => session.game)])
    return { ...table, key }
  }

  test('reopening the link once the Game has started watches it under their name, and is told why', async () => {
    const { server, code, key } = await removeCleoAndStart()
    const cleo = await server.connect()

    const watching = await cleo.open(code, key)
    expect(watching).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
    expect(watching.session.observers).toEqual([{ name: 'Cleo' }])
    expect(names(watching.session)).toEqual(['Anna', 'Bo'])
  })

  test('joining by code in the same browser once the Game has started watches it, and is told why', async () => {
    const { server, code, key } = await removeCleoAndStart()
    const cleo = await server.connect()

    cleo.send(join(code, 'Clea', { key: 'c'.repeat(22), keys: [key], opening: 1 }))
    expect(await cleo.next()).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
  })

  test('is still told in the waiting list that their seat was taken away', async () => {
    const table = await waitingList([])
    const key = await removeCleo(table)
    const cleo = await table.server.connect()

    expect(await cleo.open(table.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
  })

  // Cleo's page heard of the removal in the waiting list, and put the key of her seat apart.
  async function removeCleoTellAndStart () {
    const table = await waitingList([FIVE_ACES, FIVE_NINES])
    const key = await removeCleo(table)
    const page = await table.server.connect()
    expect(await page.open(table.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
    page.close()
    const [anna, bo] = table.devices
    anna.send({ type: 'start', counters: 1 })
    await Promise.all([until(anna, ({ session }) => session.game), until(bo, ({ session }) => session.game)])
    return { ...table, key }
  }

  test('whose page heard of it there, reopening the link once the Game has started, watches it and is told why', async () => {
    const { server, code, key } = await removeCleoTellAndStart()
    const cleo = await server.connect()

    cleo.send({ type: 'open', code, keys: [], removedKeys: [key], opening: 1 })
    const watching = await cleo.next()
    expect(watching).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
    expect(watching.session.observers).toEqual([{ name: 'Cleo' }])
  })

  test('whose page heard of it there, joining by code once the Game has started, watches it and is told why', async () => {
    const { server, code, key } = await removeCleoTellAndStart()
    const cleo = await server.connect()

    cleo.send(join(code, 'Clea', { key: 'c'.repeat(22), keys: [], removedKeys: [key], opening: 1 }))
    expect(await cleo.next()).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
  })

  test('a Join held up since their page heard of it there makes an Observer with the key that browser put apart', async () => {
    const { server, code, key, devices: [anna] } = await removeCleoTellAndStart()
    // Sent before the page heard of the removal, with the key of her seat among the others.
    const heldUp = await server.connect()
    heldUp.send(join(code, 'Cleo', { key: 'h'.repeat(22), keys: [key], opening: 1 }))
    expect(await heldUp.next()).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
    heldUp.close()
    await heldUp.closed()
    await until(anna, ({ session }) => session.observers?.[0].disconnected)

    // Reopening the link in that browser gets that place, with the reason.
    const cleo = await server.connect()
    cleo.send({ type: 'open', code, keys: ['h'.repeat(22)], removedKeys: [key], opening: 2 })
    expect(await cleo.next()).toMatchObject({ type: 'session', you: null, key, watching: { place: 0, removed: true } })
  })
})

describe('a removal', () => {
  test('no longer lets a browser watch once it has a new seat, so an older tab with that key gets no place', async () => {
    const table = await waitingList([FIVE_ACES, FIVE_NINES, FIVE_NINES])
    const key = await removeCleo(table)
    const [anna, bo] = table.devices
    // A newer tab of Cleo's browser hears of the removal and joins again as Clea.
    const newer = await table.server.connect()
    expect(await newer.open(table.code, key, 10)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
    newer.send(join(table.code, 'Clea', { key: 'n'.repeat(22), keys: [], removedKeys: [key], opening: 11 }))
    expect(names((await newer.next()).session)).toEqual(['Anna', 'Bo', 'Clea'])
    anna.send({ type: 'start', counters: 1 })
    await Promise.all([anna, bo, newer].map(device => until(device, ({ session }) => session.game)))

    // An older tab that still has the key of the removed seat connects again.
    const older = await table.server.connect()
    expect(await older.open(table.code, key, 1)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
  })

  test('no longer lets a browser watch once it has a seat again by the key of another', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const key = await removeCleo(game)
    const [anna] = game.devices
    const newcomer = await game.server.connect()
    newcomer.send(join(game.code, 'Dilan', { key: 'd'.repeat(22), opening: 5 }))
    await newcomer.next('session')
    await anna.next('session')

    // A page of that browser opens with both keys, and gets the place of the one that has it.
    const page = await game.server.connect()
    page.send({ type: 'open', code: game.code, keys: ['d'.repeat(22)], removedKeys: [key], opening: 6 })
    expect(await page.next()).toMatchObject({ type: 'session', key: 'd'.repeat(22), watching: { place: 0 } })
    await anna.next('session')
    const older = await game.server.connect()
    expect(await older.open(game.code, key, 1)).toEqual({ type: 'invited', removed: true, takenAway: [key] })
  })
})

describe('a Join held up on a connection the browser gave up', () => {
  test('gives no place in a later Game once that browser had its seat back, and a Join on purpose still does', async () => {
    const game = await startGame([FIVE_ACES, FIVE_ACES, FIVE_NINES], { names: ['Anna', 'Bo'], counters: 1 })
    const [anna] = game.devices
    // Bo's page sent a Join with the key of his seat, which is held up, and got the seat back
    // on a new connection. The browser keeps only that key, not the one the Join proposed.
    const key = game.devices[1].key
    const bo = await game.server.connect()
    expect(await bo.open(game.code, key, 5)).toMatchObject({ type: 'session', you: 1 })
    await anna.next('session')
    game.devices[1] = bo
    await game.act(0, roll)
    await game.act(0, announce('Five of a kind', 6))
    await game.act(1, challenge)
    bo.close()
    await bo.closed()
    await anna.next('session')
    // "Play again" leaves Bo out, Cleo joins, and the Host starts another Game.
    anna.send(playAgain)
    await until(anna, ({ session }) => !session.game)
    const cleo = await game.server.connect()
    await cleo.join(game.code, 'Cleo')
    await anna.next('session')
    anna.send({ type: 'start', counters: 1 })
    await Promise.all([until(anna, ({ session }) => session.game), until(cleo, ({ session }) => session.game)])

    const heldUp = await game.server.connect()
    heldUp.send(join(game.code, 'Bo', { key: 'h'.repeat(22), keys: [key], opening: 5 }))
    expect(await heldUp.next()).toEqual({ type: 'invited', removed: true, takenAway: [key] })

    const again = await game.server.connect()
    again.send(join(game.code, 'Bo', { key: 'j'.repeat(22), keys: [key], opening: 6 }))
    expect(await again.next()).toMatchObject({ type: 'session', you: null, key: 'j'.repeat(22), watching: { place: 0 } })
    const { session } = await until(anna, ({ session }) => session.observers)
    expect(session.observers).toEqual([{ name: 'Bo' }])
  })
})

describe('"Play again"', () => {
  test('seats the Observers who are connected last in the waiting list, with no Games won', async () => {
    const game = await startGame([FIVE_ACES], { names: ['Anna', 'Bo'], counters: 1 })
    const { device: cleo } = await watchGame(game, 'Cleo')
    const { device: dilan } = await watchGame(game, 'Dilan')
    const { device: ebba } = await watchGame(game, 'Ebba')
    ebba.close()
    await ebba.closed()
    await game.act(0, roll)
    await game.act(0, announce('Five of a kind', 6))
    await game.act(1, challenge)

    game.devices[0].send(playAgain)
    const { session, you, watching } = await until(cleo, ({ session }) => !session.game)
    expect(session.players).toEqual([
      { name: 'Anna', host: true, gamesWon: 1 },
      { name: 'Bo', host: false, gamesWon: 0 },
      { name: 'Cleo', host: false, gamesWon: 0 },
      { name: 'Dilan', host: false, gamesWon: 0 }
    ])
    expect(session.observers).toBeUndefined()
    expect(you).toBe(2)
    expect(watching).toBeUndefined()
    expect((await until(dilan, ({ session }) => !session.game)).you).toBe(3)

    const ebbaAgain = await game.server.connect()
    expect(await ebbaAgain.open(game.code, ebba.key)).toEqual({ type: 'invited', removed: true, takenAway: [ebba.key] })
  })
})
