import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startGameServer } from './player-device.js'

let server

beforeEach(async () => { server = await startGameServer() })
afterEach(async () => { await server.stop() })

describe('creating a Session', () => {
  test('the creator gets a short code and is the Host in the waiting list', async () => {
    const anna = await server.connect()

    const session = await anna.create('Anna')

    expect(session.code).toMatch(/^[A-Z]{5}$/)
    expect(session.players).toEqual([{ name: 'Anna', host: true, gamesWon: 0 }])
  })
})

describe('joining a Session', () => {
  test('a player who joins by code sees the waiting list in joining order', async () => {
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    await (await server.connect()).join(code, 'Bo')

    const session = await (await server.connect()).join(code, 'Cleo')

    expect(session.players).toEqual([
      { name: 'Anna', host: true, gamesWon: 0 },
      { name: 'Bo', host: false, gamesWon: 0 },
      { name: 'Cleo', host: false, gamesWon: 0 }
    ])
  })

  test('everyone already in the Session sees the updated waiting list', async () => {
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    const bo = await server.connect()
    await bo.join(code, 'Bo')
    await anna.next('session')

    await (await server.connect()).join(code, 'Cleo')

    const names = ['Anna', 'Bo', 'Cleo']
    expect((await anna.next('session')).session.players.map(p => p.name)).toEqual(names)
    expect((await bo.next('session')).session.players.map(p => p.name)).toEqual(names)
  })

  test('each device is told which player in the waiting list it is', async () => {
    const anna = await server.connect()
    anna.send({ type: 'create', name: 'Anna' })
    const { session: { code }, you: annaFirst } = await anna.next('session')
    const bo = await server.connect()

    bo.send({ type: 'join', code, name: 'Bo' })

    expect(annaFirst).toBe(0)
    expect((await bo.next('session')).you).toBe(1)
    expect((await anna.next('session')).you).toBe(0)
  })
})

describe('typing names and codes', () => {
  test('names with dotted and dotless i are distinct under default Unicode case folding', async () => {
    const host = await server.connect()
    const { code } = await host.create('Dilan')
    const guest = await server.connect()

    guest.send({ type: 'join', code, name: 'Dılan' })

    expect(await guest.next()).toMatchObject({
      type: 'session',
      session: { players: [{ name: 'Dilan' }, { name: 'Dılan' }] }
    })
  })

  test('a code may be typed in lower case with spaces around it, and names are kept without surrounding spaces', async () => {
    const anna = await server.connect()
    const { code } = await anna.create('  Anna ')

    const session = await (await server.connect()).join(` ${code.toLowerCase()} `, ' Bo ')

    expect(session.code).toBe(code)
    expect(session.players.map(p => p.name)).toEqual(['Anna', 'Bo'])
  })
})

describe('refusals', () => {
  test('an unknown code is refused with a clear message', async () => {
    const bo = await server.connect()

    bo.send({ type: 'join', code: 'IIIII', name: 'Bo' })

    expect(await bo.next('error')).toEqual({
      type: 'error',
      reason: 'unknown-session',
      message: 'There is no session with the code IIIII. Check the code and try again.'
    })
  })

  test('a name already in use is refused, ignoring case and surrounding spaces', async () => {
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    const other = await server.connect()

    other.send({ type: 'join', code, name: '  aNNA ' })

    expect(await other.next('error')).toEqual({
      type: 'error',
      reason: 'name-taken',
      message: 'Someone in this session is already called Anna. Choose another name.'
    })
  })

  test.each([
    ['Σ', 'ς'],
    ['ß', 'ẞ'],
    ['ẞ', 'ss']
  ])('names that differ only by Unicode case are refused: %s and %s', async (first, second) => {
    const host = await server.connect()
    const { code } = await host.create(first)
    const other = await server.connect()

    other.send({ type: 'join', code, name: second })

    expect(await other.next('error')).toMatchObject({ reason: 'name-taken' })
  })

  test.each(['You', 'you', ' YOU ', 'yOu', 'ＹＯＵ'])('the name %j is reserved, when creating and when joining', async name => {
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    const other = await server.connect()

    other.send({ type: 'create', name })
    const createError = await other.next('error')
    other.send({ type: 'join', code, name })
    const joinError = await other.next('error')

    const expected = {
      type: 'error',
      reason: 'name-reserved',
      message: 'The name You is reserved, as the game calls each player You on their own screen. Choose another name.'
    }
    expect(createError).toEqual(expected)
    expect(joinError).toEqual(expected)
    other.send({ type: 'join', code, name: 'You Two' })
    expect((await other.next('session')).session.players.map(player => player.name)).toEqual(['Anna', 'You Two'])
  })

  test('a ninth player is refused', async () => {
    const host = await server.connect()
    const { code } = await host.create('Player 1')
    for (let n = 2; n <= 8; n++) await (await server.connect()).join(code, `Player ${n}`)
    const ninth = await server.connect()

    ninth.send({ type: 'join', code, name: 'Player 9' })

    expect(await ninth.next('error')).toEqual({
      type: 'error',
      reason: 'session-full',
      message: 'This session already has eight players.'
    })
  })

  test('a blank name is refused, when creating and when joining', async () => {
    const anna = await server.connect()
    const { code } = await anna.create('Anna')
    const other = await server.connect()

    other.send({ type: 'create', name: '   ' })
    const createError = await other.next('error')
    other.send({ type: 'join', code, name: '' })
    const joinError = await other.next('error')

    const expected = { type: 'error', reason: 'name-required', message: 'Type a name.' }
    expect(createError).toEqual(expected)
    expect(joinError).toEqual(expected)
  })

  test('a name longer than 20 characters is refused', async () => {
    const other = await server.connect()

    other.send({ type: 'create', name: 'A'.repeat(21) })

    expect(await other.next('error')).toEqual({
      type: 'error',
      reason: 'name-too-long',
      message: 'Use a name of 20 characters or fewer.'
    })
  })

  test('a malformed message is refused and the device can still create a Session', async () => {
    const device = await server.connect()

    for (const message of [{ type: 'join', code: 42, name: 'Bo' }, { type: 'create' }, { type: 'dance' }, 'not an object']) {
      device.send(message)
      expect(await device.next('error')).toMatchObject({ reason: 'bad-request' })
    }

    expect((await device.create('Bo')).players).toEqual([{ name: 'Bo', host: true, gamesWon: 0 }])
  })

  test('a device already in a Session cannot create or join another', async () => {
    const anna = await server.connect()
    await anna.create('Anna')
    const { code } = await (await server.connect()).create('Bo')

    anna.send({ type: 'join', code, name: 'Anna' })
    const joinError = await anna.next('error')
    anna.send({ type: 'create', name: 'Anna' })
    const createError = await anna.next('error')

    const expected = { type: 'error', reason: 'already-joined', message: 'You are already in a session. Open the front page to start another.' }
    expect(joinError).toEqual(expected)
    expect(createError).toEqual(expected)
  })

  test('an oversized message closes that connection and does not stop the server for others', async () => {
    const flooder = await server.connect()

    flooder.send({ type: 'create', name: 'x'.repeat(10000) })

    // 1009: the message is too big.
    expect(await flooder.closed()).toBe(1009)
    expect((await (await server.connect()).create('Bo')).players).toEqual([{ name: 'Bo', host: true, gamesWon: 0 }])
  })

  test('a malformed upgrade request is refused and does not stop the server', async () => {
    const { closed } = await server.sendRawUpgrade('//')

    expect(closed).toBe(true)
    expect((await (await server.connect()).create('Bo')).players).toEqual([{ name: 'Bo', host: true, gamesWon: 0 }])
  })

  test('an upgrade request for any other path is refused and the connection closed', async () => {
    const { response, closed } = await server.sendRawUpgrade('/elsewhere')

    expect(response).toMatch(/^HTTP\/1\.1 404 /)
    expect(closed).toBe(true)
  })
})
