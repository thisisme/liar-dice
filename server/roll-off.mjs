const HAND_NAMES = [
  'Highest single number',
  'One pair',
  'Two pair',
  'Three of a kind',
  'Low straight',
  'High straight',
  'Full house',
  'Four of a kind',
  'Five of a kind'
]

// The first number ranks the type. The rest are just the faces that break ties.
function rankHand (dice) {
  const counts = Array(7).fill(0)
  for (const face of dice) counts[face]++
  const groups = [...counts.entries()].filter(([, count]) => count > 0)
  groups.sort(([faceA, countA], [faceB, countB]) => countB - countA || faceB - faceA)
  const faces = groups.map(([face]) => face)
  const multiplicities = groups.map(([, count]) => count).join('')

  switch (multiplicities) {
    case '5': return [8, faces[0]]
    case '41': return [7, faces[0]]
    case '32': return [6, faces[0], faces[1]]
    case '311': return [3, faces[0]]
    case '221': return [2, faces[0], faces[1]]
    case '2111': return [1, faces[0]]
    default:
      // Five distinct faces form a straight only if the lowest is 2 or the highest is 5.
      if (faces[4] === 2) return [5]
      if (faces[0] === 5) return [4]
      return [0, faces[0]]
  }
}

function compareHands (left, right) {
  for (let i = 0; i < left.length; i++) {
    const difference = left[i] - right[i]
    if (difference) return difference
  }
  return 0
}

export function rollOffForFirstTurn (playerCount, rollDie) {
  let contenders = Array.from({ length: playerCount }, (_, player) => player)
  const rollOff = []

  while (contenders.length > 1) {
    const rolls = contenders.map(player => {
      const dice = Array.from({ length: 5 }, () => rollDie())
      return { player, dice, rank: rankHand(dice) }
    })
    const highest = rolls.reduce((best, roll) => compareHands(roll.rank, best.rank) > 0 ? roll : best)
    contenders = rolls.filter(roll => compareHands(roll.rank, highest.rank) === 0).map(roll => roll.player)
    rollOff.push(rolls.map(({ player, dice, rank }) => ({ player, dice, hand: HAND_NAMES[rank[0]] })))
  }

  return { turn: contenders[0], rollOff }
}
