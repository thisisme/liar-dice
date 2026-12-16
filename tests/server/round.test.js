import { afterEach, expect, test } from 'vitest'
import { startGameServer } from './player-device.js'

let server

afterEach(async () => { await server?.stop() })

const FIVE_NINES = [1, 1, 1, 1, 1]
const FIVE_ACES = [6, 6, 6, 6, 6]

// Starts a Game in which Anna (player 0) wins the roll-off and starts. Each later
// throw of five dice comes from `throws`. `everyone` is each player's latest view.
async function startGame (throws, { names = ['Anna', 'Bo', 'Cleo'], counters = 3 } = {}) {
  const rollOff = names.map((_, player) => player === 0 ? FIVE_ACES : FIVE_NINES)
  const dice = [...rollOff, ...throws].flat()
  server = await startGameServer({
    rollDie () {
      if (!dice.length) throw new Error('The Game used more dice than expected.')
      return dice.shift()
    }
  })
  const devices = [await server.connect()]
  const { code } = await devices[0].create(names[0])
  for (const name of names.slice(1)) {
    const device = await server.connect()
    await device.join(code, name)
    await Promise.all(devices.map(other => other.next('session')))
    devices.push(device)
  }

  const everyone = () => Promise.all(devices.map(async device => (await device.next()).session))
  return {
    devices,
    views: await act(0, { type: 'start', counters }),
    act,
    // Sends a message that must be refused, and resolves with the reason.
    async refused (player, message) {
      devices[player].send(message)
      const answer = await devices[player].next()
      expect(answer.type).toBe('error')
      return answer.reason
    }
  }

  // One player acts, and every device gets the new state. Resolves with what each received.
  async function act (player, message) {
    devices[player].send(message)
    return everyone()
  }
}

const announce = (hand, ...faces) => ({ type: 'announce', hand, faces })
const roll = { type: 'roll' }
const accept = { type: 'accept' }
const challenge = { type: 'challenge' }

test('the starter throws all five dice hidden, and only the starter receives them', async () => {
  const { views: [before], act } = await startGame([[1, 2, 2, 4, 6]])
  expect(before.game).toMatchObject({ turn: 0, phase: 'roll' })
  expect(before.game).not.toHaveProperty('dice')

  const [anna, bo, cleo] = await act(0, roll)

  expect(anna.game).toMatchObject({ turn: 0, phase: 'announce', dice: [1, 2, 2, 4, 6] })
  for (const view of [bo, cleo]) {
    expect(view.game).toEqual({ turn: 0, phase: 'announce', rollOff: before.game.rollOff })
  }
})

test('the starter cannot throw again', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)

  expect(await refused(0, roll)).toBe('wrong-moment')
})

test('an Announcement reaches everyone and passes the Turn, while only the announcer sees the dice', async () => {
  const { views: [before], act } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)

  const [anna, bo, cleo] = await act(0, announce('Two pair', 5, 3))

  const shared = {
    turn: 1,
    phase: 'respond',
    rollOff: before.game.rollOff,
    announcement: { player: 0, hand: 'Two pair', faces: [5, 3] }
  }
  expect(anna.game).toEqual({ ...shared, dice: [1, 2, 2, 4, 6] })
  expect(bo.game).toEqual(shared)
  expect(cleo.game).toEqual(shared)
})

test('Accepting hands the same hidden dice to the next player alone', async () => {
  const { views: [before], act } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)
  await act(0, announce('One pair', 5))

  const [anna, bo, cleo] = await act(1, accept)

  const shared = {
    turn: 1,
    phase: 'announce',
    rollOff: before.game.rollOff,
    announcement: { player: 0, hand: 'One pair', faces: [5] }
  }
  expect(anna.game).toEqual(shared)
  expect(bo.game).toEqual({ ...shared, dice: [1, 2, 2, 4, 6] })
  expect(cleo.game).toEqual(shared)
})

test('the Turn passes in play order and back to the first player', async () => {
  const { act } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)
  await act(0, announce('One pair', 1))
  await act(1, accept)
  await act(1, announce('One pair', 2))
  await act(2, accept)

  const [anna, bo, cleo] = await act(2, announce('One pair', 3))

  expect(anna.game).toMatchObject({ turn: 0, phase: 'respond', announcement: { player: 2, hand: 'One pair', faces: [3] } })
  expect(anna.game).not.toHaveProperty('dice')
  expect(bo.game).not.toHaveProperty('dice')
  expect(cleo.game.dice).toEqual([1, 2, 2, 4, 6])
})

// Lowest to highest, with every neighbouring step the rules describe.
const ASCENDING = [
  ['Highest single number', 1], ['Highest single number', 6],
  ['One pair', 1], ['One pair', 6],
  ['Two pair', 2, 1], ['Two pair', 5, 4], ['Two pair', 6, 1], ['Two pair', 6, 5],
  ['Three of a kind', 1], ['Three of a kind', 6],
  ['Low straight'], ['High straight'],
  ['Full house', 1, 2], ['Full house', 1, 6], ['Full house', 2, 1], ['Full house', 6, 5],
  ['Four of a kind', 1], ['Four of a kind', 6],
  ['Five of a kind', 1], ['Five of a kind', 6]
]

test('any higher Announcement can be made whatever the dice show, and no equal or lower one', async () => {
  const { act, refused } = await startGame([FIVE_NINES])
  await act(0, roll)
  await act(0, announce(...ASCENDING[0]))

  for (let step = 1; step < ASCENDING.length; step++) {
    const player = step % 3
    await act(player, accept)
    for (const notHigher of ASCENDING.slice(0, step)) {
      expect(await refused(player, announce(...notHigher))).toBe('announcement-too-low')
    }
    const [view] = await act(player, announce(...ASCENDING[step]))
    const [hand, ...faces] = ASCENDING[step]
    expect(view.game.announcement).toEqual({ player, hand, faces })
  }
})

test.each([
  ['an unknown Hand', 'Six of a kind', [1]],
  ['a Hand that is not text', 8, [6]],
  ['no faces', 'One pair', undefined],
  ['too few faces', 'Two pair', [5]],
  ['too many faces', 'One pair', [5, 3]],
  ['a face for a straight', 'High straight', [6]],
  ['a face below Nine', 'One pair', [0]],
  ['a face above Ace', 'Five of a kind', [7]],
  ['a face as text', 'One pair', ['5']],
  ['nested faces', 'One pair', [[5]]],
  ['the same face twice in two pair', 'Two pair', [5, 5]],
  ['the lower pair first', 'Two pair', [3, 5]],
  ['the same face twice in a full house', 'Full house', [5, 5]]
])('an Announcement with %s is refused', async (_problem, hand, faces) => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)

  expect(await refused(0, { type: 'announce', hand, faces })).toBe('invalid-announcement')

  const [anna] = await act(0, announce('One pair', 2))
  expect(anna.game.phase).toBe('respond')
})

test('after five aces, only a Challenge is possible', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)
  await act(0, announce('Five of a kind', 6))

  expect(await refused(1, accept)).toBe('challenge-required')

  const [anna] = await act(1, challenge)
  expect(anna.game.result).toMatchObject({ challenger: 1, loser: 0 })
})

test('a Challenge shows the dice and the same result to everyone, and the challenger starts the next Round', async () => {
  const { act } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)
  await act(0, announce('Three of a kind', 4))

  const views = await act(1, challenge)

  for (const view of views) {
    expect(view.game).toEqual({
      turn: 1,
      phase: 'roll',
      rollOff: view.game.rollOff,
      result: {
        announcement: { player: 0, hand: 'Three of a kind', faces: [4] },
        dice: [1, 2, 2, 4, 6],
        hand: 'One pair',
        faces: [2],
        challenger: 1,
        loser: 0
      }
    })
    expect(view.players.map(player => player.counters)).toEqual([2, 3, 3])
  }
})

test.each([
  ['a lower type', [1, 1, 1, 2, 2], ['Four of a kind', 1], 0],
  ['a lower face', [4, 4, 4, 6, 6], ['Three of a kind', 5], 1],
  ['the same type with a lower face', [4, 4, 1, 2, 6], ['One pair', 5], 0],
  ['the same pair with other leftover dice', [5, 5, 1, 2, 3], ['One pair', 5], 1],
  ['two pair with a lower second pair', [5, 5, 2, 2, 6], ['Two pair', 5, 3], 0],
  ['two pair with a higher second pair', [5, 5, 4, 4, 1], ['Two pair', 5, 3], 1],
  ['a full house with a lower three', [2, 2, 2, 6, 6], ['Full house', 3, 1], 0],
  ['a full house with a lower pair', [3, 3, 3, 1, 1], ['Full house', 3, 2], 0],
  ['exactly the announced full house', [3, 2, 3, 2, 3], ['Full house', 3, 2], 1],
  ['exactly the announced straight', [5, 4, 3, 2, 1], ['Low straight'], 1],
  ['the lower straight', [5, 4, 3, 2, 1], ['High straight'], 0],
  ['a higher type', FIVE_NINES, ['Four of a kind', 6], 1]
])('a Challenge to dice showing %s (%j, announced %j) costs player %i a Counter', async (_case, dice, announced, loser) => {
  const { act } = await startGame([dice])
  await act(0, roll)
  await act(0, announce(...announced))

  const [view] = await act(1, challenge)

  expect(view.game.result.loser).toBe(loser)
  expect(view.players.map(player => player.counters)).toEqual([0, 1, 2].map(player => player === loser ? 2 : 3))
  expect(view.game).toMatchObject({ turn: 1, phase: 'roll' })
})

test('a Challenge after Accepting is against the latest announcer', async () => {
  const { act } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)
  await act(0, announce('One pair', 2))
  await act(1, accept)
  await act(1, announce('One pair', 3))

  const [view] = await act(2, challenge)

  expect(view.game).toMatchObject({ turn: 2, result: { announcement: { player: 1 }, challenger: 2, loser: 1 } })
  expect(view.players.map(player => player.counters)).toEqual([3, 2, 3])
})

test('the result goes when the next starter rolls, and the new Round starts from any Announcement', async () => {
  const { act } = await startGame([FIVE_ACES, [1, 2, 3, 4, 6]])
  await act(0, roll)
  await act(0, announce('Five of a kind', 6))
  await act(1, challenge)

  const [anna, bo, cleo] = await act(1, roll)

  expect(bo.game.dice).toEqual([1, 2, 3, 4, 6])
  for (const view of [anna, cleo]) {
    expect(view.game).toEqual({ turn: 1, phase: 'announce', rollOff: view.game.rollOff })
  }
  const [next] = await act(1, announce('Highest single number', 1))
  expect(next.game).toMatchObject({ turn: 2, phase: 'respond' })
})

test('only the player whose Turn it is can act, and only as the moment allows', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  const pair = announce('One pair', 2)
  const refusals = async allowed => {
    const reasons = {}
    for (const player of [0, 1, 2]) {
      for (const message of [roll, pair, accept, challenge]) {
        if (allowed.player === player && allowed.types.includes(message.type)) continue
        reasons[`${player} ${message.type}`] = await refused(player, message)
      }
    }
    for (const [action, reason] of Object.entries(reasons)) {
      expect([action, reason]).toEqual([action, action.startsWith(allowed.player) ? 'wrong-moment' : 'not-your-turn'])
    }
  }

  await refusals({ player: 0, types: ['roll'] })
  await act(0, roll)
  await refusals({ player: 0, types: ['announce'] })
  await act(0, pair)
  await refusals({ player: 1, types: ['accept', 'challenge'] })
  await act(1, challenge)
  await refusals({ player: 1, types: ['roll'] })
})

test('a device without a Game in progress cannot play', async () => {
  await startGame([])
  const stranger = await server.connect()
  const waiting = await server.connect()
  await waiting.create('Dilan')

  for (const device of [stranger, waiting]) {
    for (const message of [roll, announce('One pair', 2), accept, challenge]) {
      device.send(message)
      expect(await device.next()).toMatchObject({ type: 'error', reason: 'no-game' })
    }
  }
})

test('no message can choose the dice or act for another player', async () => {
  const { refused } = await startGame([])

  for (const message of [
    { ...roll, dice: FIVE_ACES },
    { ...roll, player: 0 },
    { ...announce('One pair', 2), player: 1 },
    { ...accept, player: 1 },
    { ...challenge, loser: 1 }
  ]) {
    expect(await refused(0, message)).toBe('bad-request')
  }
})

test('play stops when a player loses their last Counter', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]], { counters: 1 })
  await act(0, roll)
  await act(0, announce('One pair', 2))

  const views = await act(1, challenge)

  for (const view of views) {
    expect(view.players.map(player => player.counters)).toEqual([1, 0, 1])
    expect(view.game).toMatchObject({ turn: null, phase: 'stopped', result: { loser: 1 } })
  }
  for (const player of [0, 1, 2]) expect(await refused(player, roll)).toBe('not-your-turn')
})

test('a message whose type is not text is refused and the Game goes on', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])

  for (const type of [{ toString: 1 }, ['roll'], null, 1]) {
    expect(await refused(0, { type })).toBe('bad-request')
  }

  const [anna] = await act(0, roll)
  expect(anna.game.phase).toBe('announce')
})
