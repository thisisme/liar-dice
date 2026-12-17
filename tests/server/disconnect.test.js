import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { accept, announce, FIVE_NINES, hiddenRoll, openRoll, roll, startGame } from './game-table.js'
import { startGameServer } from './player-device.js'

const MIXED = [1, 2, 2, 4, 6]

const disconnected = session => session.players.filter(player => player.disconnected).map(player => player.name)

// A waiting list with these players, who have all been told about each other.
async function startSession (...names) {
  const server = await startGameServer()
  onTestFinished(() => server.stop())
  const devices = []
  let code
  for (const name of names) {
    const device = await server.connect()
    if (devices.length) await device.join(code, name)
    else code = (await device.create(name)).code
    await Promise.all(devices.map(other => other.next('session')))
    devices.push(device)
  }
  return { server, code, devices }
}

async function disconnect (device) {
  device.close()
  await device.closed()
}

// Resolves once the server has handled what happened before, such as a closed connection.
async function served (server) {
  const device = await server.connect()
  device.send({ type: 'ping' })
  await device.next()
  await disconnect(device)
}

describe('coming back', () => {
  test('a player who returns in the waiting list has the same place, and the others see them leave and return', async () => {
    const { server, code, devices: [anna, bo, cleo] } = await startSession('Anna', 'Bo', 'Cleo')

    await disconnect(bo)
    for (const other of [anna, cleo]) expect(disconnected((await other.next('session')).session)).toEqual(['Bo'])

    const answer = await (await server.connect()).open(code, bo.key)

    expect(answer).toMatchObject({ type: 'session', you: 1, key: bo.key })
    for (const { session } of [answer, await anna.next('session'), await cleo.next('session')]) {
      expect(session.players.map(player => player.name)).toEqual(['Anna', 'Bo', 'Cleo'])
      expect(disconnected(session)).toEqual([])
    }
  })

  test('a player who returns on their Turn gets the same Counters and dice, and plays on', async () => {
    const { act, code, devices, server } = await startGame([MIXED, [5], [3]], { names: ['Anna', 'Bo'], counters: 4 })
    await act(0, roll)
    await act(0, announce('One pair', 2))
    await act(1, accept)
    await act(1, openRoll(0))
    const [, before] = await act(1, hiddenRoll(1))
    const { key } = devices[1]
    await disconnect(devices[1])
    const { session: toAnna } = await devices[0].next('session')
    expect(toAnna.game).toMatchObject({ turn: 1, phase: 'announce' })
    expect(toAnna.game).not.toHaveProperty('dice')

    devices[1] = await server.connect()
    const { session, you } = await devices[1].open(code, key)
    await devices[0].next('session')

    expect(you).toBe(1)
    expect(session.game.dice).toEqual([5, 3, 2, 4, 6])
    expect(session).toEqual(before)
    const [view] = await act(1, announce('One pair', 3))
    expect(view.game).toMatchObject({ turn: 0, phase: 'respond', announcement: { player: 1 } })
  })

  test('a player who may not see the hidden dice does not get them by returning', async () => {
    const { act, code, devices, server } = await startGame([MIXED], { names: ['Anna', 'Bo'] })
    await act(0, roll)
    const { key } = devices[1]
    await disconnect(devices[1])

    const { session } = await (await server.connect()).open(code, key)

    expect(session.game).toMatchObject({ turn: 0, phase: 'announce' })
    expect(session.game).not.toHaveProperty('dice')
  })

  test('each player gets a different key, and never that of another player', async () => {
    const { code, devices: [anna, bo] } = await startSession('Anna', 'Bo')

    expect(anna.key).toMatch(/^[\w-]{20,}$/)
    expect(bo.key).toMatch(/^[\w-]{20,}$/)
    expect(anna.key).not.toBe(bo.key)
    expect(JSON.stringify(await anna.open(code, anna.key))).not.toContain(bo.key)
  })

  test.each([undefined, 'not a key', ''])('without the right key there is no seat to return to: %s', async key => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    await disconnect(bo)
    expect(disconnected((await anna.next('session')).session)).toEqual(['Bo'])
    const stranger = await server.connect()

    expect(await stranger.open(code, key)).toEqual({ type: 'invited' })

    // The stranger can still join, under another name.
    expect((await stranger.join(code, 'Cleo')).players).toHaveLength(3)
  })

  test('a key only works for its own Session', async () => {
    const { server, devices: [anna] } = await startSession('Anna')
    const { code } = await (await server.connect()).create('Bo')

    expect(await (await server.connect()).open(code, anna.key)).toEqual({ type: 'invited' })
  })

  test('a malformed request to return is refused', async () => {
    const { server, code } = await startSession('Anna')
    const device = await server.connect()

    for (const message of [{ code: 5 }, { keys: 5 }, { keys: null }, { keys: undefined }, { keys: [5] }, { opening: 'x' }, { opening: 1.5 }, { opening: undefined }]) {
      device.send({ type: 'open', code, keys: [], opening: 1, ...message })
      expect(await device.next()).toMatchObject({ type: 'error', reason: 'bad-request' })
    }
  })

  test('a player whose Join was never answered has a seat all the same, with the key they proposed', async () => {
    const { server, code, devices: [anna] } = await startSession('Anna')
    const key = 'b'.repeat(22)
    const bo = await server.connect()
    bo.freeze()
    bo.send({ type: 'join', code, name: 'Bo', key, opening: 1 })
    expect((await anna.next('session')).session.players).toHaveLength(2)

    expect(await (await server.connect()).open(code, key, 1)).toMatchObject({ type: 'session', you: 1, key })
  })

  test('joining again with the same key gives the same seat, also once the Game has started', async () => {
    const { server, code, devices: [anna] } = await startSession('Anna')
    const join = { type: 'join', code, name: 'Bo', key: 'b'.repeat(22), opening: 1 }
    const bo = await server.connect()
    bo.send(join)
    expect(await bo.next()).toMatchObject({ type: 'session', you: 1 })
    await anna.next('session')
    await disconnect(bo)
    await anna.next('session')

    const again = await server.connect()
    again.send(join)
    const { session, you } = await again.next()
    expect(you).toBe(1)
    expect(session.players.map(player => player.name)).toEqual(['Anna', 'Bo'])
    await anna.next('session')
    anna.send({ type: 'start', counters: 3 })
    await anna.next('session')
    await again.next('session')
    await disconnect(again)

    const third = await server.connect()
    third.send(join)
    expect(await third.next()).toMatchObject({ type: 'session', you: 1, session: { game: { phase: 'roll' } } })
  })

  test('a browser with several keys for a Session gets the seat of the first that has one', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const device = await server.connect()

    device.send({ type: 'open', code, keys: ['n'.repeat(22), bo.key, anna.key], opening: 1 })

    expect(await device.next()).toMatchObject({ type: 'session', you: 1, key: bo.key })
  })

  test('joining again from a browser that has a seat gives that seat back, whatever the name', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const cleo = await server.connect()

    cleo.send({ type: 'join', code, name: 'Cleo', key: 'c'.repeat(22), keys: ['n'.repeat(22), bo.key], opening: 1 })

    const { session, you, key } = await cleo.next()
    expect(session.players.map(player => player.name)).toEqual(['Anna', 'Bo'])
    expect({ you, key }).toEqual({ you: 1, key: bo.key })
    expect(await bo.next()).toEqual({ type: 'replaced' })
    expect(disconnected((await anna.next('session')).session)).toEqual(['Bo'])
    expect(disconnected((await anna.next('session')).session)).toEqual([])
  })

  test('joining again with their own name gives a player who left their seat back, also once the Game has started', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const join = { type: 'join', code, name: 'Bo', key: 'c'.repeat(22), keys: [bo.key], opening: 1 }
    await disconnect(bo)
    await anna.next('session')

    const again = await server.connect()
    again.send(join)
    expect(await again.next()).toMatchObject({ type: 'session', you: 1, key: bo.key })
    await anna.next('session')
    anna.send({ type: 'start', counters: 3 })
    await again.next('session')
    await disconnect(again)

    const third = await server.connect()
    third.send(join)
    expect(await third.next()).toMatchObject({ type: 'session', you: 1, key: bo.key, session: { game: { phase: 'roll' } } })
  })

  test('joining with keys that have no seat in the Session gives a new one', async () => {
    const { server, code, devices: [anna] } = await startSession('Anna')
    const elsewhere = await server.connect()
    await elsewhere.create('Dilan')
    const bo = await server.connect()
    const join = { type: 'join', code, name: 'Anna', key: 'b'.repeat(22), keys: [elsewhere.key], opening: 1 }

    bo.send(join)
    expect(await bo.next()).toMatchObject({ type: 'error', reason: 'name-taken' })
    bo.send({ ...join, name: 'Bo' })
    expect(await bo.next()).toMatchObject({ type: 'session', you: 1, key: 'b'.repeat(22) })
    expect((await anna.next('session')).session.players).toHaveLength(2)
  })

  test('a malformed key is refused when joining', async () => {
    const { server, code } = await startSession('Anna')
    const device = await server.connect()

    for (const message of [{ key: 5 }, { key: null }, { key: '' }, { key: 'short' }, { key: 'x'.repeat(23) }, { key: '!'.repeat(22) }, { opening: undefined }, { keys: 5 }, { keys: null }, { keys: [5] }, { key: undefined, keys: ['b'.repeat(22)] }]) {
      device.send({ type: 'join', code, name: 'Bo', key: 'b'.repeat(22), keys: [], opening: 1, ...message })
      expect(await device.next()).toMatchObject({ type: 'error', reason: 'bad-request' })
    }
  })

  test('opening the link a second time moves the seat there, and the first device is told', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const second = await server.connect()

    expect(await second.open(code, bo.key)).toMatchObject({ type: 'session', you: 1 })

    expect(await bo.next()).toEqual({ type: 'replaced' })
    await bo.closed()
    second.send({ type: 'start', counters: 3 })
    expect(await second.next()).toMatchObject({ type: 'error', reason: 'host-required' })
    // Bo left one device and returned on the other.
    expect(disconnected((await anna.next('session')).session)).toEqual(['Bo'])
    expect(disconnected((await anna.next('session')).session)).toEqual([])
  })

  test('what the first device still sends after that is ignored', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    anna.freeze()
    const second = await server.connect()
    await second.open(code, anna.key)
    const third = await server.connect()
    await third.open(code, bo.key)
    await second.next('session')
    await second.next('session')

    // Anna is the Host again by now, so the old device could do harm if it were heard.
    anna.send({ type: 'open', code, keys: [anna.key], opening: 1000000 })
    anna.send({ type: 'start', counters: 3 })
    await server.hasRead(anna)

    const answer = await second.open(code, anna.key)
    expect(answer).toMatchObject({ type: 'session', you: 0 })
    expect(answer.session.players[0].host).toBe(true)
    expect(answer.session.game).toBeUndefined()
    second.send({ type: 'start', counters: 3 })
    expect((await second.next()).session.game).toBeDefined()
  })

  test('a page that connects again gets its seat back, but not from a page opened later', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    await disconnect(bo)
    await anna.next('session')
    for (let n = 0; n < 2; n++) {
      const same = await server.connect()
      expect(await same.open(code, bo.key, 20)).toMatchObject({ type: 'session', you: 1 })
      await disconnect(same)
    }
    const later = await server.connect()
    expect(await later.open(code, bo.key, 22)).toMatchObject({ type: 'session', you: 1 })

    // 21 was opened before `later` too, but the server never heard of it.
    for (const opening of [20, 21]) {
      const earlier = await server.connect()
      expect(await earlier.open(code, bo.key, opening)).toEqual({ type: 'replaced' })
    }

    expect(await later.open(code, bo.key, 22)).toMatchObject({ type: 'session', you: 1 })
  })

  // A page numbers its messages, also from one connection to the next.
  test.each([
    ['opening the link', {}],
    ['a Join', { type: 'join', name: 'Bo', key: 'c'.repeat(22) }]
  ])('a late request from an earlier connection of the same page does not take the seat back: %s', async (_, request) => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const open = { type: 'open', code, keys: [bo.key], opening: 20 }
    await disconnect(bo)
    await anna.next('session')
    const earlier = await server.connect()
    const current = await server.connect()
    current.send({ ...open, id: 3 })
    expect(await current.next()).toMatchObject({ type: 'session', you: 1 })
    await anna.next('session')

    earlier.send({ ...open, ...request, id: 2 })
    earlier.send({ type: 'ping', id: 4 })

    expect(await earlier.next()).toEqual({ type: 'pong', answers: 4 })
    await disconnect(earlier)
    await served(server)
    current.send({ ...open, id: 5 })
    const { type, session } = await current.next()
    expect(type).toBe('session')
    expect(disconnected(session)).toEqual([])
    // A connection the page opens after that still gets the seat.
    const next = await server.connect()
    next.send({ ...open, id: 6 })
    expect(await next.next()).toMatchObject({ type: 'session', you: 1 })
  })

  test('each answer names the message it answers, and what others cause does not', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    for (const [message, type] of [[{ type: 'ping' }, 'pong'], [{ type: 'start', counters: 0 }, 'error'], [{ type: 'dance' }, 'error'], [{ type: 'start', counters: 3 }, 'session']]) {
      anna.send({ ...message, id: 7 })
      expect(await anna.next()).toMatchObject({ type, answers: 7 })
    }
    expect(await bo.next('session')).not.toHaveProperty('answers')

    const boAgain = await server.connect()
    boAgain.send({ type: 'open', code, keys: [bo.key], opening: 1000000, id: 8 })
    expect(await boAgain.next()).toMatchObject({ type: 'session', answers: 8 })
  })

  test('a device has one seat only, even with the key of another', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    const cleo = await server.connect()
    const { code: otherCode } = await cleo.create('Cleo')

    expect(await anna.open(code, bo.key)).toMatchObject({ type: 'error', reason: 'already-joined' })
    expect(await anna.open(otherCode, cleo.key)).toMatchObject({ type: 'error', reason: 'already-joined' })

    // Bo and Cleo still have theirs.
    expect(await bo.open(code, bo.key)).toMatchObject({ type: 'session', you: 1 })
    expect(await cleo.open(otherCode, cleo.key)).toMatchObject({ type: 'session', you: 0 })
  })

  test('a seated device that asks again gets the Session, and nobody else hears of it', async () => {
    const { code, devices: [anna, bo] } = await startSession('Anna', 'Bo')

    expect(await anna.open(code, anna.key)).toMatchObject({ type: 'session', you: 0 })

    // The next message Bo gets is the answer to their own.
    bo.send({ type: 'start', counters: 3 })
    expect(await bo.next()).toMatchObject({ type: 'error', reason: 'host-required' })
  })

  test('a device can check that its connection still works', async () => {
    const { devices: [anna] } = await startSession('Anna')

    anna.send({ type: 'ping' })

    expect(await anna.next()).toEqual({ type: 'pong' })
  })
})

describe('the Host role', () => {
  const hosts = session => session.players.filter(player => player.host).map(player => player.name)

  test('passes to the next connected player in order, who keeps it when the first Host returns', async () => {
    const { server, code, devices: [anna, bo, cleo, dilan] } = await startSession('Anna', 'Bo', 'Cleo', 'Dilan')
    await disconnect(bo)
    for (const other of [anna, cleo, dilan]) expect(hosts((await other.next('session')).session)).toEqual(['Anna'])

    await disconnect(anna)
    for (const other of [cleo, dilan]) expect(hosts((await other.next('session')).session)).toEqual(['Cleo'])

    const annaAgain = await server.connect()
    expect(hosts((await annaAgain.open(code, anna.key)).session)).toEqual(['Cleo'])
    for (const other of [cleo, dilan]) expect(hosts((await other.next('session')).session)).toEqual(['Cleo'])
    annaAgain.send({ type: 'start', counters: 3 })
    expect(await annaAgain.next()).toMatchObject({ type: 'error', reason: 'host-required' })
    cleo.send({ type: 'start', counters: 3 })
    expect((await cleo.next()).session.game).toBeDefined()
  })

  test('passes on when the Host returns before the server knows that the connection is lost', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')

    const { session } = await (await server.connect()).open(code, anna.key)

    expect(hosts(session)).toEqual(['Bo'])
    expect(disconnected((await bo.next('session')).session)).toEqual(['Anna'])
    expect(hosts((await bo.next('session')).session)).toEqual(['Bo'])
  })

  test('passes on when the Host returns before the server has finished closing the connection', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    anna.close()
    anna.freeze()
    await served(server)

    const { session } = await (await server.connect()).open(code, anna.key)

    expect(hosts(session)).toEqual(['Bo'])
    expect(disconnected(session)).toEqual([])
    expect(disconnected((await bo.next('session')).session)).toEqual(['Anna'])
    expect(hosts((await bo.next('session')).session)).toEqual(['Bo'])
  })

  test('goes round from the last player in order to the first', async () => {
    const { server, code, devices: [anna, bo, cleo] } = await startSession('Anna', 'Bo', 'Cleo')
    await disconnect(anna)
    await Promise.all([bo, cleo].map(device => device.next('session')))
    const annaAgain = await server.connect()
    await annaAgain.open(code, anna.key)
    await Promise.all([bo, cleo].map(device => device.next('session')))
    await disconnect(bo)
    expect(hosts((await cleo.next('session')).session)).toEqual(['Cleo'])
    await annaAgain.next('session')

    await disconnect(cleo)

    expect(hosts((await annaAgain.next('session')).session)).toEqual(['Anna'])
  })

  test('waits while nobody is connected, and then goes to the first to return', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    await disconnect(bo)
    await anna.next('session')
    await disconnect(anna)

    const { session } = await (await server.connect()).open(code, bo.key)

    expect(hosts(session)).toEqual(['Bo'])
    expect(disconnected(session)).toEqual(['Anna'])
  })

  test('stays with a Host who returns before anyone else', async () => {
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    await disconnect(bo)
    await anna.next('session')
    await disconnect(anna)

    expect(hosts((await (await server.connect()).open(code, anna.key)).session)).toEqual(['Anna'])
  })

  test('goes to a newcomer when every other player is disconnected', async () => {
    const { server, code, devices: [anna] } = await startSession('Anna')
    await disconnect(anna)

    expect(hosts(await (await server.connect()).join(code, 'Bo'))).toEqual(['Bo'])
  })
})

describe('time', () => {
  const MINUTE = 60 * 1000

  afterEach(() => { vi.useRealTimers() })

  test('a Session with nobody connected for an hour ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { server, code, devices: [anna, bo] } = await startSession('Anna', 'Bo')
    await disconnect(bo)
    await anna.next('session')
    vi.advanceTimersByTime(50 * MINUTE)
    await disconnect(anna)
    await served(server)

    // The hour runs from when the last player left.
    vi.advanceTimersByTime(59 * MINUTE)
    const boAgain = await server.connect()
    expect(await boAgain.open(code, bo.key)).toMatchObject({ type: 'session', you: 1 })

    // It starts again each time, and someone who only looks does not keep the Session.
    await disconnect(boAgain)
    await served(server)
    vi.advanceTimersByTime(59 * MINUTE)
    const stranger = await server.connect()
    expect(await stranger.open(code)).toEqual({ type: 'invited' })
    vi.advanceTimersByTime(MINUTE)

    const ended = {
      type: 'error',
      reason: 'session-ended',
      message: `Session ${code} has ended or does not exist. Start a new session, or check the code.`
    }
    for (const key of [anna.key, bo.key, undefined]) expect(await stranger.open(code, key)).toEqual(ended)
    stranger.send({ type: 'join', code, name: 'Cleo' })
    expect(await stranger.next()).toMatchObject({ type: 'error', reason: 'unknown-session' })
  })

  test('the Game waits for a disconnected player for as long as someone is connected', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { act, code, devices, server } = await startGame([FIVE_NINES], { names: ['Anna', 'Bo'] })
    await act(0, roll)
    const { key } = devices[0]
    await disconnect(devices[0])
    await devices[1].next('session')

    vi.advanceTimersByTime(5 * 60 * MINUTE)

    const { session } = await (await server.connect()).open(code, key)
    expect(session.game).toMatchObject({ turn: 0, phase: 'announce', dice: FIVE_NINES })
    expect(session.players.map(({ counters }) => counters)).toEqual([3, 3])
  })

  test('a device that goes silent without closing its connection is disconnected within half a minute', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const server = await startGameServer()
    onTestFinished(() => server.stop())
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    const bo = await server.connect({ autoPong: false })
    await bo.join(code, 'Bo')
    await anna.next('session')

    vi.advanceTimersByTime(MINUTE / 4)
    // Anna's device answers the server's check before these.
    for (let n = 0; n < 2; n++) {
      anna.send({ type: 'ping' })
      expect(await anna.next()).toEqual({ type: 'pong' })
    }
    vi.advanceTimersByTime(MINUTE / 4)

    await bo.closed()
    const { session } = await anna.next('session')
    expect(disconnected(session)).toEqual(['Bo'])
  })
})
