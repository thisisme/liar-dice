import { expect, test } from 'vitest'
import {
  accept, announce, challenge, FIVE_ACES, FIVE_NINES, hiddenRoll, openRoll, roll, startGame
} from './game-table.js'

const countersOf = view => view.players.map(player => player.counters)

// One Round in which `starter` Announces five aces and `challenger` does not believe it.
// With FIVE_ACES the challenger loses the Counter, with any other dice the starter does.
async function playRound ({ act }, starter, challenger) {
  await act(starter, roll)
  await act(starter, announce('Five of a kind', 6))
  return act(challenger, challenge)
}

test('a player with no Counters is skipped while the others play on', async () => {
  const game = await startGame([FIVE_ACES, FIVE_NINES], { counters: 1 })
  // Bo loses the only Counter by challenging wrongly.
  await playRound(game, 0, 1)
  await game.act(2, roll)

  const [toAnna] = await game.act(2, announce('One pair', 1))
  expect(toAnna.game).toMatchObject({ turn: 0, phase: 'respond' })

  await game.act(0, accept)
  const [toCleo] = await game.act(0, announce('One pair', 2))
  expect(toCleo.game).toMatchObject({ turn: 2, phase: 'respond' })
})

test('if the challenger is out, the next player in order with Counters starts the Round', async () => {
  const game = await startGame([FIVE_ACES, FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo', 'Dilan'], counters: 1 })

  const [afterBo] = await playRound(game, 0, 1)
  expect(countersOf(afterBo)).toEqual([1, 0, 1, 1])
  expect(afterBo.game).toMatchObject({ turn: 2, phase: 'roll', result: { challenger: 1, loser: 1 } })

  // Dilan is last in order, so the Turn goes round to Anna.
  const [afterDilan] = await playRound(game, 2, 3)
  expect(countersOf(afterDilan)).toEqual([1, 0, 1, 0])
  expect(afterDilan.game).toMatchObject({ turn: 0, phase: 'roll' })
})

test('a challenger with Counters left starts the next Round when the announcer is out', async () => {
  const game = await startGame([FIVE_NINES], { counters: 1 })

  const [view] = await playRound(game, 0, 1)

  expect(countersOf(view)).toEqual([0, 1, 1])
  expect(view.game).toMatchObject({ turn: 1, phase: 'roll', result: { loser: 0 } })
})

test('a player who is out sees the Game without ever receiving hidden dice, and cannot act', async () => {
  const game = await startGame([FIVE_NINES, [1, 2, 2, 4, 6], [5], [3]], { counters: 1 })
  await playRound(game, 0, 1)

  const watched = []
  for (const [player, message] of [
    [1, roll],
    [1, announce('One pair', 2)],
    [2, accept],
    [2, openRoll(0)],
    [2, hiddenRoll(1)],
    [2, announce('One pair', 3)]
  ]) {
    const [anna] = await game.act(player, message)
    expect(anna.game).not.toHaveProperty('dice')
    expect(anna.game).not.toHaveProperty('faceUp')
    expect(anna.game).not.toHaveProperty('thrown')
    for (const refused of [roll, accept, challenge, announce('Five of a kind', 6), openRoll(0)]) {
      expect(await game.refused(0, refused)).toBe('not-your-turn')
    }
    watched.push(anna.game)
  }

  expect(watched.at(-1)).toMatchObject({
    turn: 1,
    phase: 'respond',
    announcement: { player: 2, hand: 'One pair', faces: [3] },
    openDice: [5],
    rerolls: [{ type: 'open', count: 1, faces: [5] }, { type: 'hidden', count: 1 }]
  })
})

test('the last player with Counters wins, and every device is told who', async () => {
  const game = await startGame([FIVE_NINES, FIVE_ACES], { counters: 1 })
  const afterFirst = await playRound(game, 0, 1)
  for (const view of afterFirst) expect(view.game).not.toHaveProperty('winner')

  const views = await playRound(game, 1, 2)

  for (const view of views) {
    expect(countersOf(view)).toEqual([0, 1, 0])
    expect(view.game).toMatchObject({ turn: null, phase: 'over', winner: 1, result: { dice: FIVE_ACES, loser: 2 } })
  }
  for (const player of [0, 1, 2]) expect(await game.refused(player, roll)).toBe('not-your-turn')
})

test('a Game of eight players ends with one winner', async () => {
  const names = ['Anna', 'Bo', 'Cleo', 'Dilan', 'Eli', 'Fay', 'Gus', 'Hedda']
  // Each starter lies and is caught, until only Hedda has a Counter.
  const game = await startGame(Array(7).fill(FIVE_NINES), { names, counters: 1 })
  let views
  for (let starter = 0; starter < 7; starter++) views = await playRound(game, starter, starter + 1)

  for (const view of views) {
    expect(countersOf(view)).toEqual([0, 0, 0, 0, 0, 0, 0, 1])
    expect(view.game).toMatchObject({ phase: 'over', winner: 7 })
  }
})

const playAgain = { type: 'play-again' }
const playersOf = view => view.players.map(({ name, host, gamesWon }) => [name, host, gamesWon])

// A Game that Anna, the Host, has just lost to Bo. `throws` are for the next Game.
async function finishGame (throws = [], names = ['Anna', 'Bo']) {
  const game = await startGame([FIVE_NINES, ...throws], { names, counters: 1 })
  return { ...game, views: await playRound(game, 0, 1) }
}

test('the winner gets a Game won, which every device sees', async () => {
  const { views } = await finishGame()

  for (const view of views) expect(playersOf(view)).toEqual([['Anna', true, 0], ['Bo', false, 1]])
})

test('"Play again" returns everyone to the waiting list under the same code, with a Host who was out', async () => {
  const { act, code } = await finishGame()

  const views = await act(0, playAgain)

  for (const view of views) {
    expect(view).toEqual({
      code,
      players: [
        { name: 'Anna', host: true, gamesWon: 0 },
        { name: 'Bo', host: false, gamesWon: 1 }
      ]
    })
  }
})

test('after "Play again" a newcomer joins with no Games won, and the next Game has new Counters and counts too', async () => {
  // Cleo wins the roll-off. Then every starter lies and is caught.
  const rollOff = [FIVE_NINES, FIVE_NINES, FIVE_ACES]
  const game = await finishGame([...rollOff, ...Array(5).fill(FIVE_NINES)])
  const { act, code, devices, server } = game
  await act(0, playAgain)

  const cleo = await server.connect()
  const waiting = await cleo.join(code, 'Cleo')
  expect(playersOf(waiting)).toEqual([['Anna', true, 0], ['Bo', false, 1], ['Cleo', false, 0]])
  await Promise.all(devices.map(device => device.next('session')))
  devices.push(cleo)

  const [started] = await act(0, { type: 'start', counters: 2 })
  expect(started.players.map(({ counters }) => counters)).toEqual([2, 2, 2])
  expect(started.game).toMatchObject({ turn: 2, phase: 'roll' })
  expect(started.game).not.toHaveProperty('result')
  expect(playersOf(started)).toEqual(playersOf(waiting))

  await playRound(game, 2, 0)
  await playRound(game, 0, 1)
  await playRound(game, 1, 2)
  await playRound(game, 2, 0)
  const views = await playRound(game, 0, 1)
  for (const view of views) {
    expect(view.game.winner).toBe(1)
    expect(playersOf(view)).toEqual([['Anna', true, 0], ['Bo', false, 2], ['Cleo', false, 0]])
  }
})

test('"Play again" leaves out players who are no longer connected, and their places and names are free', async () => {
  const names = ['Anna', 'Bo', 'Cleo', 'Dilan', 'Eli', 'Fay', 'Gus', 'Hedda']
  const game = await startGame(Array(7).fill(FIVE_NINES), { names, counters: 1 })
  for (let starter = 0; starter < 7; starter++) await playRound(game, starter, starter + 1)
  const [anna, bo, ...others] = game.devices
  bo.close()
  await bo.closed()
  await others[0].next('session')

  anna.send(playAgain)

  const { session, you } = await others[0].next('session')
  expect(you).toBe(1)
  expect(session.players.map(({ name }) => name)).toEqual(names.filter(name => name !== 'Bo'))

  // Bo's old seat is gone, and with it the Games won.
  const boDevice = await game.server.connect()
  expect(await boDevice.open(game.code, bo.key)).toEqual({ type: 'invited', removed: true, takenAway: [bo.key] })
  const boAgain = await boDevice.join(game.code, 'Bo')
  expect(playersOf(boAgain).slice(-2)).toEqual([['Hedda', false, 1], ['Bo', false, 0]])

  const ninth = await game.server.connect()
  ninth.send({ type: 'join', code: game.code, name: 'Ines' })
  expect(await ninth.next()).toMatchObject({ type: 'error', reason: 'session-full' })
})

test('a Host left alone by "Play again" waits for another player', async () => {
  const { code, devices: [anna, bo], server } = await finishGame()
  bo.close()
  await bo.closed()
  await anna.next('session')

  anna.send(playAgain)
  expect((await anna.next('session')).session.players).toHaveLength(1)
  anna.send({ type: 'start', counters: 3 })
  expect(await anna.next()).toMatchObject({ type: 'error', reason: 'too-few-players' })

  const cleo = await server.connect()
  expect(playersOf(await cleo.join(code, 'Cleo'))).toEqual([['Anna', true, 0], ['Cleo', false, 0]])
})

test('only the Host can "Play again", and only once the Game is over', async () => {
  const game = await startGame([FIVE_NINES], { names: ['Anna', 'Bo'], counters: 1 })
  expect(await game.refused(0, playAgain)).toBe('game-in-progress')

  await playRound(game, 0, 1)
  expect(await game.refused(1, playAgain)).toBe('host-required')
  expect(await game.refused(0, { ...playAgain, counters: 5 })).toBe('bad-request')
  // Until then no Game can start, and someone who joins is in the next one.
  expect(await game.refused(0, { type: 'start', counters: 3 })).toBe('game-in-progress')
  const latecomer = await game.server.connect()
  latecomer.send({ type: 'join', code: game.code, name: 'Cleo' })
  const joined = await latecomer.next()
  expect(joined).toMatchObject({ type: 'session', you: 2 })
  expect(joined.session.players[2]).toEqual({ name: 'Cleo', host: false, gamesWon: 0, nextGame: true })
  await Promise.all(game.devices.map(device => device.next('session')))
  latecomer.send(playAgain)
  expect(await latecomer.next()).toMatchObject({ type: 'error', reason: 'host-required' })

  await game.act(0, playAgain)
  expect(await game.refused(0, playAgain)).toBe('no-game')
  expect(await game.refused(1, roll)).toBe('no-game')
})
