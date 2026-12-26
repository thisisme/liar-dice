import { describe, expect, test } from 'vitest'
import { announce, challenge, FIVE_ACES, roll, startGame } from './game-table.js'

const removeObserver = name => ({ type: 'remove-observer', name })
const join = (code, name, more) => ({ type: 'join', code, name, ...more })
const observerNames = ({ session }) => (session.observers ?? []).map(({ name }) => name)

// Someone joins the Game of Anna, Bo and Cleo while it runs, and every player sees it.
async function watch (game, name) {
  const device = await game.server.connect()
  device.send(join(game.code, name))
  const [watching] = await Promise.all([device.next(), ...game.devices.map(phone => phone.next('session'))])
  return { device, watching }
}

// The Host removes an Observer. Resolves with what each player then sees.
async function hostRemoves (game, name) {
  game.devices[0].send(removeObserver(name))
  return Promise.all(game.devices.map(phone => phone.next('session')))
}

describe('the Host removes an Observer', () => {
  test('only the Host can, and only someone who watches', async () => {
    const game = await startGame([])
    const { device: dilan } = await watch(game, 'Dilan')
    const [anna, bo] = game.devices

    for (const device of [bo, dilan]) {
      device.send(removeObserver('Dilan'))
      expect(await device.next()).toMatchObject({ type: 'error', reason: 'host-required', message: 'Only the host can remove someone who is watching.' })
    }
    for (const name of ['Nobody', 'Bo']) {
      anna.send(removeObserver(name))
      expect(await anna.next()).toMatchObject({ type: 'error', reason: 'unknown-observer', message: `${name} is not watching this game.` })
    }
    for (const message of [{ type: 'remove-observer' }, { type: 'remove-observer', name: 3 }, { ...removeObserver('Dilan'), extra: 1 }]) {
      anna.send(message)
      expect(await anna.next()).toMatchObject({ type: 'error', reason: 'bad-request' })
    }
    // Dilan still watches, so the Host can remove them.
    anna.send(removeObserver('Dilan'))
    const [view] = await Promise.all(game.devices.map(phone => phone.next('session')))
    expect(observerNames(view)).toEqual([])
  })

  test('one who is connected is told why at once, and leaves the Watching line on every device', async () => {
    const game = await startGame([])
    const { device: dilan, watching } = await watch(game, 'Dilan')
    await watch(game, 'Ebba')
    await dilan.next('session')

    const views = await hostRemoves(game, 'Dilan')
    for (const view of views) {
      expect(observerNames(view)).toEqual(['Ebba'])
      expect(view.session.players.map(({ name }) => name)).toEqual(['Anna', 'Bo', 'Cleo'])
    }
    expect(await dilan.next()).toEqual({ type: 'invited', removed: true, takenAway: [watching.key], watched: true })

    // That page can join again at once, as a newcomer, under any free name.
    dilan.send(join(game.code, 'Dilan', { key: 'd'.repeat(22), keys: [], removedKeys: [watching.key], opening: 1e9 }))
    const again = await dilan.next()
    expect(again).toMatchObject({ type: 'session', you: null, key: 'd'.repeat(22), watching: { place: 1 } })
    expect(again.watching.removed).toBeUndefined()
    // That page was told why already.
    expect(again.watching.unwatched).toBeUndefined()
    expect(observerNames(again)).toEqual(['Ebba', 'Dilan'])
  })

  test('reopening the link afterwards is told why, and starts them as a new Observer, whom the Host can remove again', async () => {
    const game = await startGame([])
    const { device: dilan, watching: { key } } = await watch(game, 'Dilan')
    dilan.close()
    await dilan.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    const views = await hostRemoves(game, 'Dilan')
    for (const view of views) expect(observerNames(view)).toEqual([])

    const page = await game.server.connect()
    expect(await page.open(game.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key], watched: true })
    // The browser puts the key apart: it no longer gives them a place to watch, but tells why.
    page.send({ type: 'open', code: game.code, keys: [], removedKeys: [key], opening: 1e9 })
    expect(await page.next()).toEqual({ type: 'invited', watched: true })
    page.send(join(game.code, 'Dino', { key: 'e'.repeat(22), keys: [], removedKeys: [key], opening: 1e9 }))
    const again = await page.next()
    expect(again).toMatchObject({ type: 'session', you: null, watching: { place: 0 } })
    expect(again.watching.removed).toBeUndefined()
    expect(again.watching.unwatched).toBeUndefined()
    await Promise.all(game.devices.map(phone => phone.next('session')))

    const [view] = await hostRemoves(game, 'Dino')
    expect(observerNames(view)).toEqual([])
    expect(await page.next()).toEqual({ type: 'invited', removed: true, takenAway: ['e'.repeat(22)], watched: true })
  })

  test('one who was away and joins again by code before hearing of it watches as someone new, and is told why', async () => {
    const game = await startGame([])
    const { device: dilan, watching: { key } } = await watch(game, 'Dilan')
    dilan.close()
    await dilan.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    await hostRemoves(game, 'Dilan')

    // The front page of that browser knows nothing of the removal: the key is among its keys.
    const page = await game.server.connect()
    page.send(join(game.code, 'Dino', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    const [again, view] = await Promise.all([page.next(), game.devices[0].next('session')])
    expect(again).toMatchObject({ type: 'session', you: null, key: 'f'.repeat(22), watching: { place: 0, unwatched: true } })
    expect(again.watching.removed).toBeUndefined()
    expect(observerNames(view)).toEqual(['Dino'])
    // Other devices are not told why.
    expect(JSON.stringify(view)).not.toContain('unwatched')

    // Reloading keeps the reason, as for any Observer told why they watch.
    page.close()
    await page.closed()
    const reopened = await game.server.connect()
    expect(await reopened.open(game.code, 'f'.repeat(22), 1e9 + 1)).toMatchObject({ watching: { place: 0, unwatched: true } })
  })

  test('one who was away and joins again by code is told why also when the name is taken or there is no place', async () => {
    const game = await startGame([], { names: ['Anna', 'Bo', 'Cleo', 'Dilan', 'Ebba', 'Filip'] })
    const { device: gunn, watching: { key } } = await watch(game, 'Gunn')
    await watch(game, 'Hedda')
    gunn.close()
    await gunn.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    await hostRemoves(game, 'Gunn')
    const why = 'The host removed you from watching this game while you were away.'

    const page = await game.server.connect()
    page.send(join(game.code, 'Hedda', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'error', reason: 'name-taken', message: `${why} Someone in this session is already called Hedda. Choose another name.` })

    await watch(game, 'Ines')
    page.send(join(game.code, 'Gunn', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'error', reason: 'session-full', message: `${why} This session already has eight people, counting those watching.` })

    // Anyone else is refused as before.
    page.send(join(game.code, 'Gunn', { key: 'g'.repeat(22), keys: [], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'error', reason: 'session-full', message: 'This session already has eight people, counting those watching.' })
  })

  // Known behaviour: a name the game refuses is refused first, and the reason comes once the name is right.
  test('one who was away and joins again by code with a name the game refuses is told why once the name is right', async () => {
    const game = await startGame([])
    const { device: dilan, watching: { key } } = await watch(game, 'Dilan')
    dilan.close()
    await dilan.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    await hostRemoves(game, 'Dilan')

    const page = await game.server.connect()
    page.send(join(game.code, 'You', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'error', reason: 'name-reserved' })
    page.send(join(game.code, '', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'error', reason: 'name-required' })

    page.send(join(game.code, 'Dino', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    expect(await page.next()).toMatchObject({ type: 'session', you: null, watching: { place: 0, unwatched: true } })
  })

  test('one who was away and joins again by code once the Game is over is told why, until "Play again"', async () => {
    const game = await startGame([FIVE_ACES], { names: ['Anna', 'Bo'], counters: 1 })
    const [anna, bo] = game.devices
    const { device: dilan, watching: { key } } = await watch(game, 'Dilan')
    dilan.close()
    await dilan.closed()
    await Promise.all(game.devices.map(phone => phone.next('session')))
    await hostRemoves(game, 'Dilan')
    for (const [device, message] of [[anna, roll], [anna, announce('Five of a kind', 6)], [bo, challenge]]) {
      device.send(message)
      await Promise.all(game.devices.map(phone => phone.next('session')))
    }

    const page = await game.server.connect()
    page.send(join(game.code, 'Dino', { key: 'f'.repeat(22), keys: [key], opening: 1e9 }))
    const [again, view] = await Promise.all([page.next(), anna.next('session')])
    expect(again).toMatchObject({ type: 'session', you: 2, unwatched: true })
    expect(again.session.players[2]).toMatchObject({ name: 'Dino', nextGame: true })
    expect(JSON.stringify(view)).not.toContain('unwatched')

    anna.send({ type: 'play-again' })
    const [waiting] = await Promise.all([page.next('session'), anna.next('session'), bo.next('session')])
    expect(waiting.unwatched).toBeUndefined()
    // The removal no longer holds in the next Game: that key gives no place, and no reason.
    const later = await game.server.connect()
    later.send({ type: 'open', code: game.code, keys: [], removedKeys: [key], opening: 2e9 })
    expect(await later.next()).toEqual({ type: 'invited' })
  })

  test('a removed player who watches can be removed, and then no longer watches by reopening the link', async () => {
    const game = await startGame([FIVE_ACES], { counters: 1 })
    const [anna, bo, cleo] = game.devices
    const key = cleo.key
    cleo.close()
    await cleo.closed()
    await Promise.all([anna.next('session'), bo.next('session')])
    anna.send({ type: 'remove', name: 'Cleo' })
    await Promise.all([anna.next('session'), bo.next('session')])
    const back = await game.server.connect()
    expect(await back.open(game.code, key)).toMatchObject({ watching: { place: 0, removed: true } })
    game.devices = [anna, bo]
    await Promise.all(game.devices.map(phone => phone.next('session')))

    const [view] = await hostRemoves(game, 'Cleo')
    expect(observerNames(view)).toEqual([])
    // The removed player keeps their line in the play order until the Game is over.
    expect(view.session.players[2]).toMatchObject({ name: 'Cleo', removed: true })
    expect(await back.next()).toEqual({ type: 'invited', removed: true, takenAway: [key], watched: true })

    const page = await game.server.connect()
    expect(await page.open(game.code, key)).toEqual({ type: 'invited', removed: true, takenAway: [key], watched: true })
  })

  test('someone seated since is a player, whom removing an Observer does not touch', async () => {
    const game = await startGame([FIVE_ACES])
    await watch(game, 'Dilan')
    const [anna, bo] = game.devices
    for (const [device, message] of [[anna, roll], [anna, announce('Five of a kind', 6)], [bo, challenge]]) {
      device.send(message)
      await Promise.all(game.devices.map(phone => phone.next('session')))
    }

    anna.send(removeObserver('Dilan'))
    expect(await anna.next()).toMatchObject({ type: 'error', reason: 'unknown-observer' })
  })

  test('a Join held up while the removed player joined again from another tab gives no second place', async () => {
    const game = await startGame([])
    const [k1, k2, k3] = ['a', 'b', 'c'].map(letter => letter.repeat(22))
    // Tab A of a browser watches as Dilan.
    const tabA = await game.server.connect()
    tabA.send(join(game.code, 'Dilan', { key: k1, keys: [], opening: 1 }))
    await Promise.all([tabA.next('session'), ...game.devices.map(phone => phone.next('session'))])
    // Tab B joins in the same browser, but its Join is held up on the way.
    const tabB = await game.server.connect()
    const heldUp = join(game.code, 'Dilan', { key: k2, keys: [k1], opening: 2 })

    await hostRemoves(game, 'Dilan')
    expect(await tabA.next()).toMatchObject({ type: 'invited', removed: true, takenAway: [k1] })
    // Tab A heard of the removal and joins again as someone new, knowing tab B's key.
    tabA.send(join(game.code, 'Eli', { key: k3, keys: [k2], removedKeys: [k1], opening: 3 }))
    const [eli] = await Promise.all([tabA.next(), ...game.devices.map(phone => phone.next('session'))])
    expect(eli).toMatchObject({ type: 'session', you: null, key: k3 })

    // The held-up Join arrives: that browser has its place already.
    tabB.send(heldUp)
    expect(await tabB.next()).toMatchObject({ type: 'invited' })
    game.devices[0].send(removeObserver('Dilan'))
    expect(await game.devices[0].next()).toMatchObject({ type: 'error', reason: 'unknown-observer' })
    game.devices[0].send(removeObserver('Eli'))
    expect(observerNames((await Promise.all(game.devices.map(phone => phone.next('session'))))[0])).toEqual([])
  })

  test('frees a place in a Session of eight', async () => {
    const game = await startGame([], { names: ['Anna', 'Bo', 'Cleo', 'Dilan', 'Ebba', 'Filip'] })
    await watch(game, 'Gunn')
    await watch(game, 'Hedda')
    await hostRemoves(game, 'Gunn')

    const { watching } = await watch(game, 'Ines')
    expect(observerNames(watching)).toEqual(['Hedda', 'Ines'])
  })
})
