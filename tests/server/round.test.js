import { expect, test } from 'vitest'
import {
  accept, announce, challenge, FIVE_ACES, FIVE_NINES, hiddenRoll, openRoll, roll, startGame, withKickers
} from './game-table.js'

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
    announcement: { player: 0, hand: 'Two pair', faces: [5, 3], kickers: [] }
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
    announcement: { player: 0, hand: 'One pair', faces: [5], kickers: [] }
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
    expect(view.game.announcement).toEqual({ player, hand, faces, kickers: [] })
  }
})

// Faces: 9 = 1, 10 = 2, J = 3, Q = 4, K = 5, A = 6.
test('naming the leftover dice raises an Announcement, and a leftover die not named counts as a nine', async () => {
  const { act, refused } = await startGame([FIVE_NINES])
  const threeTens = announce('Three of a kind', 2)
  await act(0, roll)
  await act(0, threeTens)
  await act(1, accept)

  const [view] = await act(1, withKickers(threeTens, 4))
  expect(view.game.announcement).toEqual({ player: 1, hand: 'Three of a kind', faces: [2], kickers: [4] })

  await act(2, accept)
  expect(await refused(2, withKickers(threeTens, 4, 1))).toBe('announcement-too-low')
  expect(await refused(2, withKickers(threeTens, 4))).toBe('announcement-too-low')
  await act(2, withKickers(threeTens, 4, 3))

  await act(0, accept)
  expect(await refused(0, withKickers(threeTens, 4, 3))).toBe('announcement-too-low')
  const [last] = await act(0, withKickers(threeTens, 5, 1))
  expect(last.game.announcement).toEqual({ player: 0, hand: 'Three of a kind', faces: [2], kickers: [5] })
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
  ['the same face twice in a full house', 'Full house', [5, 5]],
  ['a leftover die that makes three tens four', 'Three of a kind', [2], [4, 2]],
  ['a leftover die that makes a pair of tens three', 'One pair', [2], [2]],
  ['two equal leftover dice that make a pair two', 'One pair', [2], [5, 5]],
  ['two equal leftover dice that make three of a kind a full house', 'Three of a kind', [2], [5, 5]],
  ['a leftover die that makes two pair a full house', 'Two pair', [5, 3], [3]],
  ['a leftover die above the highest single number', 'Highest single number', [4], [5]],
  ['leftover dice that make a straight', 'Highest single number', [6], [5, 4, 3, 2]],
  ['leftover dice that would make a straight, with the nine named', 'Highest single number', [5], [4, 3, 2, 1]],
  ['leftover dice that make a straight with the nine not named', 'Highest single number', [5], [4, 3, 2]],
  ['a nine left over from three nines', 'Three of a kind', [1], [1]],
  ['leftover dice lowest first', 'One pair', [2], [3, 4]],
  ['too many leftover dice', 'One pair', [2], [6, 5, 4, 3]],
  ['a leftover die for a full house', 'Full house', [3, 2], [6]],
  ['a leftover die for a straight', 'Low straight', [], [6]],
  ['a leftover die for five of a kind', 'Five of a kind', [2], [6]],
  ['leftover dice that are not a list', 'One pair', [2], 5],
  ['a leftover die as text', 'One pair', [2], ['5']],
  ['leftover dice given as null', 'One pair', [2], null]
])('an Announcement with %s is refused', async (_problem, hand, faces, ...kickers) => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  await act(0, roll)

  const message = { type: 'announce', hand, faces, ...(kickers.length && { kickers: kickers[0] }) }
  expect(await refused(0, message)).toBe('invalid-announcement')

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
        announcement: { player: 0, hand: 'Three of a kind', faces: [4], kickers: [] },
        dice: [1, 2, 2, 4, 6],
        hand: 'One pair',
        faces: [2],
        kickers: [6, 4, 1],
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
  ['the same pair with lower leftover dice', [5, 5, 1, 2, 3], ['One pair', 5], 0, [4]],
  ['the same pair and higher leftover dice than the nines not named', [5, 5, 1, 2, 3], ['One pair', 5], 1],
  ['exactly the announced pair and leftover dice, with a nine not named', [5, 5, 1, 2, 4], ['One pair', 5], 1, [4, 2]],
  ['three tens with higher leftover dice', [2, 5, 2, 1, 2], ['Three of a kind', 2], 1, [4, 3]],
  ['three tens with a lower second leftover die', [2, 5, 2, 1, 2], ['Three of a kind', 2], 0, [5, 3]],
  ['three tens with the same leftover dice, the nine not named', [2, 5, 2, 1, 2], ['Three of a kind', 2], 1, [5]],
  ['the leftover die of two pair', [5, 5, 3, 3, 2], ['Two pair', 5, 3], 0, [4]],
  ['the leftover die of four of a kind', [6, 6, 6, 6, 4], ['Four of a kind', 6], 1, [3]],
  ['the leftover dice of a highest single number', [6, 4, 3, 2, 1], ['Highest single number', 6], 0, [5]],
  ['two pair with a lower second pair', [5, 5, 2, 2, 6], ['Two pair', 5, 3], 0],
  ['two pair with a higher second pair', [5, 5, 4, 4, 1], ['Two pair', 5, 3], 1],
  ['a full house with a lower three', [2, 2, 2, 6, 6], ['Full house', 3, 1], 0],
  ['a full house with a lower pair', [3, 3, 3, 1, 1], ['Full house', 3, 2], 0],
  ['exactly the announced full house', [3, 2, 3, 2, 3], ['Full house', 3, 2], 1],
  ['exactly the announced straight', [5, 4, 3, 2, 1], ['Low straight'], 1],
  ['the lower straight', [5, 4, 3, 2, 1], ['High straight'], 0],
  ['a higher type', FIVE_NINES, ['Four of a kind', 6], 1]
])('a Challenge to dice showing %s (%j, announced %j) costs player %i a Counter (Kickers named: %j)', async (_case, dice, announced, loser, kickers = []) => {
  const { act } = await startGame([dice])
  await act(0, roll)
  await act(0, withKickers(announce(...announced), ...kickers))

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
  const { server } = await startGame([])
  const stranger = await server.connect()
  const waiting = await server.connect()
  await waiting.create('Dilan')

  for (const device of [stranger, waiting]) {
    for (const message of [roll, announce('One pair', 2), accept, challenge, openRoll(0), hiddenRoll(0)]) {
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
    { ...challenge, loser: 1 },
    { ...openRoll(0), face: 6 },
    { ...hiddenRoll(0), faces: [6] }
  ]) {
    expect(await refused(0, message)).toBe('bad-request')
  }
})

test('a message whose type is not text is refused and the Game goes on', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])

  for (const type of [{ toString: 1 }, ['roll'], null, 1]) {
    expect(await refused(0, { type })).toBe('bad-request')
  }

  const [anna] = await act(0, roll)
  expect(anna.game.phase).toBe('announce')
})

// A Game in which Bo (player 1) has Accepted Anna's dice, showing 1, 2, 2, 4, 6.
// Single dice for the Rerolls that follow come from `rerolls`.
async function startReroll (...rerolls) {
  const game = await startGame([[1, 2, 2, 4, 6], rerolls])
  await game.act(0, roll)
  await game.act(0, announce('One pair', 1))
  await game.act(1, accept)
  return game
}

test('an Open roll throws one die again and shows the result to everyone', async () => {
  const { act } = await startReroll(5)

  const [anna, bo, cleo] = await act(1, openRoll(0))

  expect(bo.game).toMatchObject({ turn: 1, phase: 'announce', dice: [5, 2, 2, 4, 6], openDice: [5] })
  for (const view of [anna, cleo]) {
    expect(view.game).toEqual({
      turn: 1,
      phase: 'announce',
      rollOff: view.game.rollOff,
      announcement: { player: 0, hand: 'One pair', faces: [1], kickers: [] },
      openDice: [5],
      rerolls: [{ type: 'open', count: 1, faces: [5], number: 1 }]
    })
  }
})

test('a Hidden roll throws the chosen dice at once, and the others learn only how many', async () => {
  const { act } = await startReroll(6, 3)

  const [anna, bo, cleo] = await act(1, hiddenRoll(1, 3))

  expect(bo.game).toMatchObject({
    phase: 'announce',
    dice: [1, 6, 2, 3, 6],
    thrown: [1, 3],
    rerolls: [{ type: 'hidden', count: 2, faces: [6, 3] }]
  })
  for (const view of [anna, cleo]) {
    expect(view.game).toEqual({
      turn: 1,
      phase: 'announce',
      rollOff: view.game.rollOff,
      announcement: { player: 0, hand: 'One pair', faces: [1], kickers: [] },
      rerolls: [{ type: 'hidden', count: 2, number: 1 }]
    })
  }
})

test('Open and Hidden rolls can be mixed in any order, each die at most once per Turn', async () => {
  const { act, refused } = await startReroll(5, 3, 3, 1, 4)
  await act(1, openRoll(4))
  await act(1, hiddenRoll(0, 1))

  for (const again of [openRoll(4), openRoll(0), hiddenRoll(1), hiddenRoll(4), hiddenRoll(2, 0)]) {
    expect(await refused(1, again)).toBe('already-thrown')
  }

  await act(1, openRoll(2))
  const [anna, bo] = await act(1, hiddenRoll(3))
  expect(bo.game).toMatchObject({ dice: [3, 3, 1, 4, 5], faceUp: [2, 4], thrown: [0, 1, 2, 3, 4] })
  expect(anna.game).toMatchObject({
    openDice: [1, 5],
    rerolls: [
      { type: 'open', count: 1, faces: [5] },
      { type: 'hidden', count: 2 },
      { type: 'open', count: 1, faces: [1] },
      { type: 'hidden', count: 1 }
    ]
  })
  const [after] = await act(1, announce('One pair', 3))
  expect(after.game).toMatchObject({ turn: 2, phase: 'respond', rerolls: anna.game.rerolls })
})

test('an Open roll die stays face up on later Turns until a Hidden roll includes it', async () => {
  // Cleo keeps the open King, Anna opens it again as a Jack, and Bo hides it.
  const { act } = await startReroll(5, 3, 4)
  await act(1, openRoll(0))
  await act(1, announce('One pair', 2))

  const [, , cleoAccepts] = await act(2, accept)
  expect(cleoAccepts.game).toMatchObject({ dice: [2, 2, 4, 5, 6], faceUp: [3], openDice: [5] })
  expect(cleoAccepts.game).not.toHaveProperty('rerolls')
  expect(cleoAccepts.game).not.toHaveProperty('thrown')

  await act(2, announce('One pair', 3))
  await act(0, accept)
  const [, boWatches] = await act(0, openRoll(3))
  expect(boWatches.game.openDice).toEqual([3])

  await act(0, announce('One pair', 4))
  const [, boAccepts] = await act(1, accept)
  expect(boAccepts.game).toMatchObject({ dice: [2, 2, 3, 4, 6], faceUp: [2], openDice: [3] })
  const [anna, bo, cleo] = await act(1, hiddenRoll(2))
  expect(bo.game.dice).toEqual([2, 2, 4, 4, 6])
  expect(bo.game).not.toHaveProperty('faceUp')
  for (const view of [anna, bo, cleo]) expect(view.game).not.toHaveProperty('openDice')
})

test('the open dice and the Rerolls go when the Round ends', async () => {
  const { act } = await startReroll(1, 5)
  await act(1, openRoll(4))
  await act(1, hiddenRoll(1))
  await act(1, announce('One pair', 2))

  const views = await act(2, challenge)

  for (const view of views) {
    expect(view.game).toEqual({
      turn: 2,
      phase: 'roll',
      rollOff: view.game.rollOff,
      result: {
        announcement: { player: 1, hand: 'One pair', faces: [2], kickers: [] },
        dice: [1, 1, 2, 4, 5],
        hand: 'One pair',
        faces: [1],
        kickers: [5, 4, 2],
        challenger: 2,
        loser: 1
      }
    })
  }
})

test('a player who held the dice before cannot tell which ones were thrown', async () => {
  const { act } = await startReroll(6, 3)
  const [anna] = await act(1, openRoll(0))
  expect(anna.game).not.toHaveProperty('faceUp')
  expect(anna.game).not.toHaveProperty('thrown')
  await act(1, hiddenRoll(4))
  await act(1, announce('One pair', 2))

  const [, , cleo] = await act(2, accept)

  // Sorted by face, not in the places Anna and Bo saw them.
  expect(cleo.game).toMatchObject({ dice: [2, 2, 3, 4, 6], faceUp: [4] })
})

test('which of two equal dice is face up does not tell the next player which one was thrown hidden', async () => {
  // Bo ends with two Nines, one open and one thrown hidden, from different dice.
  const viewAfter = async (opened, hidden) => {
    const { act } = await startGame([[1, 2, 3, 4, 5], [1, 1]], { names: ['Anna', 'Bo'] })
    await act(0, roll)
    await act(0, announce('One pair', 1))
    await act(1, accept)
    await act(1, openRoll(opened))
    await act(1, hiddenRoll(hidden))
    await act(1, announce('One pair', 2))
    const [anna] = await act(0, accept)
    return anna.game
  }

  const view = await viewAfter(0, 1)

  expect(view).toMatchObject({ dice: [1, 1, 3, 4, 5], openDice: [1] })
  expect(await viewAfter(1, 0)).toEqual(view)
})

test('each Reroll has a number of its own in the Game, so the same Reroll on a later Turn is told apart', async () => {
  const { act } = await startGame([[1, 2, 3, 4, 5], [6, 6, 6, 6]], { names: ['Anna', 'Bo'] })
  await act(0, roll)
  await act(0, announce('One pair', 1))
  await act(1, accept)
  await act(1, openRoll(0))
  const [first] = await act(1, hiddenRoll(1))
  expect(first.game.rerolls).toEqual([{ type: 'open', count: 1, faces: [6], number: 1 }, { type: 'hidden', count: 1, number: 2 }])
  await act(1, announce('One pair', 2))
  await act(0, accept)
  await act(0, announce('One pair', 3))
  await act(1, accept)

  const [anna, bo] = await act(1, hiddenRoll(1))

  expect(anna.game.rerolls).toEqual([{ type: 'hidden', count: 1, number: 3 }])
  expect(bo.game.rerolls).toEqual([{ type: 'hidden', count: 1, faces: [6], number: 3 }])
})

test('Rerolling nothing is allowed', async () => {
  const { act } = await startReroll()

  const [anna] = await act(1, announce('One pair', 2))

  expect(anna.game).toMatchObject({ turn: 2, phase: 'respond' })
  expect(anna.game).not.toHaveProperty('rerolls')
})

test('only the player who Accepted can Reroll, and only until they Announce', async () => {
  const { act, refused } = await startGame([[1, 2, 2, 4, 6]])
  const rerollRefused = async (player, reason) => {
    for (const message of [openRoll(0), hiddenRoll(0, 1)]) expect(await refused(player, message)).toBe(reason)
  }

  await rerollRefused(0, 'wrong-moment')
  await act(0, roll)
  await rerollRefused(0, 'wrong-moment')
  await rerollRefused(1, 'not-your-turn')
  await act(0, announce('One pair', 2))
  await rerollRefused(1, 'wrong-moment')
  await act(1, accept)
  await rerollRefused(0, 'not-your-turn')
  await act(1, announce('One pair', 3))
  await rerollRefused(1, 'not-your-turn')
  await rerollRefused(2, 'wrong-moment')
})

test.each([
  ['an Open roll of no die', { type: 'open-roll' }],
  ['an Open roll of a die that does not exist', openRoll(5)],
  ['an Open roll of a negative place', openRoll(-1)],
  ['an Open roll of a die named as text', openRoll('0')],
  ['an Open roll of several dice', openRoll([0, 1])],
  ['a Hidden roll of no dice', hiddenRoll()],
  ['a Hidden roll without dice', { type: 'hidden-roll' }],
  ['a Hidden roll of the same die twice', hiddenRoll(0, 0)],
  ['a Hidden roll with a die that does not exist', hiddenRoll(0, 5)],
  ['a Hidden roll with a die named as text', hiddenRoll('0')],
  ['a Hidden roll of something other than a list', { type: 'hidden-roll', dice: '01' }]
])('%s is refused and throws nothing', async (_case, message) => {
  const { act, refused } = await startReroll(5)

  expect(await refused(1, message)).toBe('invalid-dice')

  const [, bo] = await act(1, openRoll(0))
  expect(bo.game.dice).toEqual([5, 2, 2, 4, 6])
})
