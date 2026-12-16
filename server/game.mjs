import { compareHands, findAnnouncement, handOf, higherAnnouncements } from '../shared/hands.mjs'
import { rollFive } from './dice.mjs'
import { rollOffForFirstTurn } from './roll-off.mjs'

const WRONG_MOMENT = { reason: 'wrong-moment', message: 'You cannot do that at this point in the round.' }

// One Game, from the opening roll-off. Players are numbers in play order.
export function createGame ({ playerCount, counters: startingCounters, rollDie }) {
  const counters = Array(playerCount).fill(startingCounters)
  const { turn: starter, rollOff } = rollOffForFirstTurn(playerCount, rollDie)

  let turn = starter
  // What the Turn waits for: 'roll' (the starter's throw), 'announce', or 'respond'
  // (Accept or Challenge). 'stopped' when nobody can play on.
  let phase = 'roll'
  let dice = null
  // The only player who may see the dice.
  let holder = null
  // The latest Announcement of this Round: { player, hand, faces }.
  let announcement = null
  // How the last Challenge went, until the next starter rolls.
  let result = null

  // Each action changes the Game, or returns why it is refused.
  const actions = {
    roll (player) {
      if (phase !== 'roll') return WRONG_MOMENT
      dice = rollFive(rollDie)
      holder = player
      result = null
      phase = 'announce'
    },

    announce (player, { hand, faces }) {
      if (phase !== 'announce') return WRONG_MOMENT
      const next = findAnnouncement(hand, faces)
      if (!next) return { reason: 'invalid-announcement', message: 'Choose a hand and its faces to announce.' }
      if (announcement && compareHands(next, announcement) <= 0) {
        return { reason: 'announcement-too-low', message: 'Announce a higher hand than the previous announcement.' }
      }
      announcement = { player, ...next }
      turn = (player + 1) % playerCount
      phase = 'respond'
    },

    accept (player) {
      if (phase !== 'respond') return WRONG_MOMENT
      if (!higherAnnouncements(announcement).length) {
        return { reason: 'challenge-required', message: 'Nothing ranks higher than this announcement, so you can only challenge it.' }
      }
      holder = player
      phase = 'announce'
    },

    challenge (player) {
      if (phase !== 'respond') return WRONG_MOMENT
      const shown = handOf(dice)
      const loser = compareHands(shown, announcement) < 0 ? announcement.player : player
      counters[loser]--
      result = { announcement, dice, ...shown, challenger: player, loser }
      announcement = null
      dice = null
      holder = null
      // Playing on without a player who is out is not built yet.
      const stopped = counters[loser] === 0
      turn = stopped ? null : player
      phase = stopped ? 'stopped' : 'roll'
    }
  }

  return {
    act (player, message) {
      if (player !== turn) return { reason: 'not-your-turn', message: 'It is not your turn.' }
      return actions[message.type](player, message)
    },

    counters (player) {
      return counters[player]
    },

    // What this player may know. Hidden dice are left out for everyone but their holder.
    viewFor (player) {
      return {
        turn,
        phase,
        rollOff,
        ...(announcement && { announcement }),
        ...(dice && player === holder && { dice }),
        ...(result && { result })
      }
    }
  }
}
