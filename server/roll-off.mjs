import { compareHands, handOf } from '../shared/hands.mjs'
import { rollFive } from './dice.mjs'

export function rollOffForFirstTurn (playerCount, rollDie) {
  let contenders = Array.from({ length: playerCount }, (_, player) => player)
  const rollOff = []

  while (contenders.length > 1) {
    const rolls = contenders.map(player => {
      const dice = rollFive(rollDie)
      return { player, dice, shown: handOf(dice) }
    })
    const highest = rolls.reduce((best, roll) => compareHands(roll.shown, best.shown) > 0 ? roll : best)
    contenders = rolls.filter(roll => compareHands(roll.shown, highest.shown) === 0).map(roll => roll.player)
    rollOff.push(rolls.map(({ player, dice, shown }) => ({ player, dice, hand: shown.hand })))
  }

  return { turn: contenders[0], rollOff }
}
