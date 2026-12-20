import { compareHands, findAnnouncement, handOf, higherAnnouncements } from '../shared/hands.mjs'
import { rollFive } from './dice.mjs'
import { rollOffForFirstTurn } from './roll-off.mjs'

const WRONG_MOMENT = { reason: 'wrong-moment', message: 'You cannot do that at this point in the round.' }

// Where each of the five dice lies, as its holder sees them.
const PLACES = [0, 1, 2, 3, 4]

const facesOf = dice => dice.map(({ face }) => face)
const placesOf = (dice, state) => dice.flatMap((die, place) => die[state] ? [place] : [])

// Takes anything, as a device can send anything.
function areDistinctPlaces (places) {
  return Array.isArray(places) && places.length > 0 &&
    places.every((place, index) => PLACES.includes(place) && places.indexOf(place) === index)
}

// One Game, from the opening roll-off. Players are numbers, their seats. Each time a Round
// is complete and the Game goes on, `newcomers()` says how many players to seat last in play
// order, from the next Round, and `seat` gets their seats in that order. A newcomer takes the
// seat of a player seated and then removed since the roll-off if there is one, else a new
// one. So the seats stay at most the opening players and eight people more, besides those
// that the screens still name: the seat of a player whose removal just cancelled the Round,
// the two that the result of the last Challenge names, and those dropped when it was
// complete.
// Each time a Round is complete, before anything else, `absent()` says which players have
// been away for too long, and `drop` gets their seats: they are out, as if removed.
export function createGame ({ playerCount, counters: startingCounters, rollDie, newcomers = () => 0, seat = () => {}, absent = () => [], drop = () => {} }) {
  const counters = Array(playerCount).fill(startingCounters)
  const { turn: starter, rollOff } = rollOffForFirstTurn(playerCount, rollDie)
  // The Counters of each player seated after the roll-off, by player.
  const seatedWith = new Map()
  // The seats in play order.
  let order = counters.map((_, player) => player)
  // The seats of removed players.
  const removed = new Set()

  let turn = starter
  // What the Turn waits for: 'roll' (the starter's throw), 'announce', or 'respond'
  // (Accept or Challenge). 'over' once only the winner has Counters.
  let phase = 'roll'
  // The five dice in play: { face, open, thrown }. `open` dice lie face up for everyone,
  // `thrown` ones were Rerolled this Turn.
  let dice = null
  // The only player who may see the dice.
  let holder = null
  // The latest Announcement of this Round: { player, hand, faces, kickers }.
  let announcement = null
  // The Rerolls of the player who Accepted last, in order: { type, count, faces, number }.
  let rerolls = []
  // How many Rerolls this Game has had. Each Reroll gets the next `number`, so that the same
  // Reroll on a later Turn is told apart from an earlier one.
  let rerollCount = 0
  // How the last Challenge went, until the next starter rolls.
  let result = null
  // The player whose removal last cancelled a Round, until the next starter rolls.
  let cancelled = null
  // The players seated when the last Round was complete, until the next starter rolls.
  let seated = []
  // The players dropped when the last Round was complete, until the next starter rolls.
  let dropped = []
  // How many Rounds are complete.
  let rounds = 0

  const isIn = player => counters[player] > 0

  // The next player in order who has Counters.
  function playerAfter (player) {
    let place = order.indexOf(player)
    do place = (place + 1) % order.length
    while (!isIn(order[place]))
    return order[place]
  }

  // The last player with Counters, or null while the Game goes on.
  function winner () {
    const left = counters.flatMap((_, player) => isIn(player) ? [player] : [])
    return left.length === 1 ? left[0] : null
  }

  // Seats the newcomers, each with as many Counters as the lowest count among the players
  // who still have Counters, connected or not.
  // A removed player's seat is free once nothing on the screens names them: not the opening
  // roll-off, a Round they cancelled, nor the result of the last Challenge.
  function seatNewcomers () {
    const lowest = Math.min(...counters.filter(count => count > 0))
    const named = new Set([cancelled, ...dropped, ...(result ? [result.announcement.player, result.challenger] : [])])
    const free = [...removed].filter(player => player >= playerCount && !named.has(player)).sort((a, b) => a - b)
    seated = Array.from({ length: newcomers() }, () => {
      const player = free.length ? free.shift() : counters.length
      removed.delete(player)
      counters[player] = lowest
      seatedWith.set(player, lowest)
      order = [...order.filter(other => other !== player), player]
      return player
    })
    if (seated.length) seat(seated)
  }

  // Puts these players out for good. Nobody loses a Counter for that.
  function putOut (players) {
    for (const player of players) {
      counters[player] = 0
      removed.add(player)
    }
  }

  // Drops the players away for too long, in play order, and says so. Not those the Round
  // waited for, as only the Host frees the Game from them, nor the last player with Counters.
  function dropAbsent (waitedFor) {
    const away = new Set(absent())
    dropped = order.filter(player => {
      if (!away.has(player) || removed.has(player) || waitedFor.includes(player)) return false
      if (isIn(player) && counters.filter(count => count > 0).length === 1) return false
      putOut([player])
      return true
    })
    if (dropped.length) drop(dropped)
  }

  // Ends the Round and all that belongs to it. The players away for too long are dropped
  // first, so that none of them starts the next Round nor counts for the newcomers' Counters.
  // If the Game goes on, the newcomers are seated, and `nextStarter()` says who starts the
  // next Round.
  function endRound (nextStarter) {
    // Whose Turn it was, and whose Announcement awaited an answer.
    const waitedFor = [turn, ...(phase === 'respond' ? [announcement.player] : [])]
    announcement = null
    dice = null
    rerolls = []
    holder = null
    rounds++
    dropAbsent(waitedFor)
    const over = winner() !== null
    if (!over) seatNewcomers()
    turn = over ? null : nextStarter()
    phase = over ? 'over' : 'roll'
  }

  // Throws the dice in these places again, or returns why that is refused.
  function reroll (type, places) {
    // The starter's throw has no Reroll: only dice that were Accepted do.
    if (phase !== 'announce' || !announcement) return WRONG_MOMENT
    if (!areDistinctPlaces(places)) return { reason: 'invalid-dice', message: 'Choose which dice to throw.' }
    const chosen = places.map(place => dice[place])
    if (chosen.some(({ thrown }) => thrown)) {
      return { reason: 'already-thrown', message: 'You can throw each die only once per turn.' }
    }
    for (const die of chosen) Object.assign(die, { face: rollDie(), open: type === 'open', thrown: true })
    rerolls.push({ type, count: chosen.length, faces: facesOf(chosen), number: ++rerollCount })
  }

  // Each action changes the Game, or returns why it is refused.
  const actions = {
    roll (player) {
      if (phase !== 'roll') return WRONG_MOMENT
      dice = rollFive(rollDie).map(face => ({ face, open: false, thrown: false }))
      holder = player
      result = null
      cancelled = null
      seated = []
      dropped = []
      phase = 'announce'
    },

    'open-roll' (player, { die }) {
      return reroll('open', [die])
    },

    'hidden-roll' (player, { dice: places }) {
      return reroll('hidden', places)
    },

    announce (player, { hand, faces, kickers }) {
      if (phase !== 'announce') return WRONG_MOMENT
      const next = findAnnouncement(hand, faces, kickers)
      if (!next) return { reason: 'invalid-announcement', message: 'Choose a hand and its faces to announce.' }
      if (announcement && compareHands(next, announcement) <= 0) {
        return { reason: 'announcement-too-low', message: 'Announce a higher hand than the previous announcement.' }
      }
      announcement = { player, ...next }
      turn = playerAfter(player)
      phase = 'respond'
    },

    accept (player) {
      if (phase !== 'respond') return WRONG_MOMENT
      if (!higherAnnouncements(announcement).length) {
        return { reason: 'challenge-required', message: 'Nothing ranks higher than this announcement, so you can only challenge it.' }
      }
      holder = player
      // Places depend only on what the new holder sees, so that a player who held the
      // dice before cannot tell which ones were thrown since.
      dice = dice.map(({ face, open }) => ({ face, open, thrown: false }))
        .sort((a, b) => a.face - b.face || a.open - b.open)
      rerolls = []
      phase = 'announce'
    },

    challenge (player) {
      if (phase !== 'respond') return WRONG_MOMENT
      const revealed = facesOf(dice).sort((a, b) => a - b)
      const shown = handOf(revealed)
      const loser = compareHands(shown, announcement) < 0 ? announcement.player : player
      counters[loser]--
      result = { announcement, dice: revealed, ...shown, challenger: player, loser, ...(!isIn(loser) && { out: true }) }
      endRound(() => isIn(player) ? player : playerAfter(player))
    }
  }

  return {
    act (player, message) {
      if (player !== turn) return { reason: 'not-your-turn', message: 'It is not your turn.' }
      return actions[message.type](player, message)
    },

    // Puts a player out of the Game for good, or returns why that is refused. The Round is
    // cancelled if it cannot go on without them. Nobody loses a Counter for that.
    remove (player) {
      if (phase === 'over') return { reason: 'game-over', message: 'The game is over, so nobody can be removed from it.' }
      putOut([player])
      const awaited = player === turn || (phase === 'respond' && player === announcement.player)
      if (!awaited && winner() === null) return
      cancelled = player
      endRound(() => playerAfter(player))
    },

    counters (player) {
      return counters[player]
    },

    // How many Rounds are complete: the number of the Round in progress, from 0.
    round () {
      return rounds
    },

    // The seats in play order, removed ones included.
    order () {
      return [...order]
    },

    // How many players have a seat in this Game, removed ones included.
    seats () {
      return counters.length
    },

    // How many Counters this player was seated with after the roll-off, or undefined.
    seatedWith (player) {
      return seatedWith.get(player)
    },

    winner,

    // What this player may know. Hidden dice, and the places of the open ones, are left
    // out for everyone but the holder.
    viewFor (player) {
      const holds = dice !== null && player === holder
      const openDice = dice ? facesOf(dice.filter(({ open }) => open)).sort((a, b) => a - b) : []
      const faceUp = holds ? placesOf(dice, 'open') : []
      const thrown = holds ? placesOf(dice, 'thrown') : []
      return {
        turn,
        phase,
        rollOff,
        // Only once a newcomer took a removed player's seat: until then, play order is by seat.
        ...(order.some((player, place) => player !== place) && { order }),
        ...(announcement && { announcement }),
        ...(holds && { dice: facesOf(dice) }),
        ...(faceUp.length && { faceUp }),
        ...(thrown.length && { thrown }),
        ...(openDice.length && { openDice }),
        ...(rerolls.length && {
          rerolls: rerolls.map(({ type, count, faces, number }) => ({
            type, count, ...((holds || type === 'open') && { faces }), number
          }))
        }),
        ...(result && { result }),
        ...(cancelled !== null && { cancelled }),
        ...(seated.length && { seated }),
        ...(dropped.length && { dropped }),
        ...(phase === 'over' && { winner: winner() })
      }
    }
  }
}
