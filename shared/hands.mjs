// The Hands of poker dice: how they rank, and which can be Announced. Used by the
// game server, which decides, and by the client, which offers only what is allowed.

// Dice faces are 1 to 6, standing for 9, 10, J, Q, K and A.
const FACES = [1, 2, 3, 4, 5, 6]

// Every Hand is { hand, faces, kickers }: its type, the faces that make it, and its
// Kickers, the leftover dice, highest first. Within a type, Hands rank by their faces
// first and then by their Kickers. An Announcement may name fewer Kickers than the
// dice have: each one it does not name counts as a nine (face 1), so nines are left out.
const HANDS_LOWEST_FIRST = [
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

// How many leftover dice each type has. Other types use all five dice.
const KICKER_COUNTS = {
  'Highest single number': 4,
  'One pair': 3,
  'Two pair': 1,
  'Three of a kind': 2,
  'Four of a kind': 1
}
const kickerCount = hand => KICKER_COUNTS[hand] ?? 0

// The Hand that five dice show.
export function handOf (dice) {
  const groups = FACES
    .map(face => ({ face, count: dice.filter(die => die === face).length }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || b.face - a.face)
  const faces = groups.map(({ face }) => face)
  const withKickers = (hand, count) => ({ hand, faces: faces.slice(0, count), kickers: faces.slice(count) })

  switch (groups.map(({ count }) => count).join('')) {
    case '5': return { hand: 'Five of a kind', faces, kickers: [] }
    case '41': return withKickers('Four of a kind', 1)
    case '32': return { hand: 'Full house', faces, kickers: [] }
    case '311': return withKickers('Three of a kind', 1)
    case '221': return withKickers('Two pair', 2)
    case '2111': return withKickers('One pair', 1)
    default:
      // Five distinct faces form a straight only if the lowest is 2 or the highest is 5.
      if (faces[4] === 2) return { hand: 'High straight', faces: [], kickers: [] }
      if (faces[0] === 5) return { hand: 'Low straight', faces: [], kickers: [] }
      return withKickers('Highest single number', 1)
  }
}

// Positive when the left Hand ranks higher, negative when lower, 0 when equal.
export function compareHands (left, right) {
  const byType = HANDS_LOWEST_FIRST.indexOf(left.hand) - HANDS_LOWEST_FIRST.indexOf(right.hand)
  if (byType) return byType
  const ranked = ({ hand, faces, kickers = [] }) =>
    [...faces, ...kickers, ...Array(kickerCount(hand) - kickers.length).fill(1)]
  const [leftFaces, rightFaces] = [ranked(left), ranked(right)]
  for (let i = 0; i < leftFaces.length; i++) {
    const difference = leftFaces[i] - rightFaces[i]
    if (difference) return difference
  }
  return 0
}

function facesFor (hand) {
  switch (hand) {
    case 'Low straight':
    case 'High straight':
      return [[]]
    case 'Two pair':
      return FACES.flatMap(high => FACES.filter(low => low < high).map(low => [high, low]))
    case 'Full house':
      return FACES.flatMap(three => FACES.filter(pair => pair !== three).map(pair => [three, pair]))
    default:
      return FACES.map(face => [face])
  }
}

// The dice that a Hand's faces stand for.
function diceOf (hand, faces) {
  const copies = {
    'One pair': [2],
    'Two pair': [2, 2],
    'Three of a kind': [3],
    'Full house': [3, 2],
    'Four of a kind': [4],
    'Five of a kind': [5]
  }[hand] ?? [1]
  return faces.flatMap((face, index) => Array(copies[index]).fill(face))
}

// The sets of at most `count` different faces, each highest first.
function setsOf (faces, count) {
  if (!faces.length || !count) return [[]]
  const [highest, ...lower] = faces
  return [...setsOf(lower, count - 1).map(set => [highest, ...set]), ...setsOf(lower, count)]
}

// The Kickers that keep the Hand its type: faces the Hand does not use, each at most once,
// below the highest for highest single number, and never making a straight, also with a
// nine not named. Nines too, though an Announcement leaves them out.
function kickersFor (hand, faces) {
  const unused = FACES.filter(face => !faces.includes(face) &&
    (hand !== 'Highest single number' || face < faces[0])).reverse()
  return setsOf(unused, kickerCount(hand)).filter(kickers => {
    const named = [...diceOf(hand, faces), ...kickers]
    // A highest single number with one die not named, and no nine named, counts it as a nine.
    const dice = hand === 'Highest single number' && named.length === 4 && !named.includes(1) ? [...named, 1] : named
    return dice.length < 5 || handOf(dice).hand === hand
  })
}

const key = (hand, faces, kickers) => JSON.stringify([hand, faces, kickers])

// Everything a player can Announce, lowest first, and each way to name one: with its
// last Kicker named as a nine or not.
const ANNOUNCEMENTS = []
const NAMED = new Map()
for (const hand of HANDS_LOWEST_FIRST) {
  for (const faces of facesFor(hand)) {
    for (const kickers of kickersFor(hand, faces)) {
      const shortest = kickers.filter(face => face !== 1)
      if (!NAMED.has(key(hand, faces, shortest))) {
        const announcement = { hand, faces, kickers: shortest }
        ANNOUNCEMENTS.push(announcement)
        NAMED.set(key(hand, faces, shortest), announcement)
      }
      NAMED.set(key(hand, faces, kickers), NAMED.get(key(hand, faces, shortest)))
    }
  }
}
ANNOUNCEMENTS.sort(compareHands)

// What can be Announced after `previous`, lowest first. Everything, if nothing was Announced yet.
export function higherAnnouncements (previous) {
  return previous ? ANNOUNCEMENTS.filter(announcement => compareHands(announcement, previous) > 0) : ANNOUNCEMENTS
}

// The Announcement with this Hand, these faces and these Kickers (none if left out), or
// undefined if there is no such Announcement. Takes anything, as a device can send anything.
export function findAnnouncement (hand, faces, kickers = []) {
  if (!Array.isArray(faces) || !Array.isArray(kickers)) return undefined
  return NAMED.get(key(hand, faces, kickers))
}
