// The Hands of poker dice: how they rank, and which can be Announced. Used by the
// game server, which decides, and by the client, which offers only what is allowed.

// Dice faces are 1 to 6, standing for 9, 10, J, Q, K and A.
const FACES = [1, 2, 3, 4, 5, 6]

// Every Hand is { hand, faces }: its type and the faces that make it, the ones that
// break ties first. Leftover dice are not part of it.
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

// The Hand that five dice show.
export function handOf (dice) {
  const groups = FACES
    .map(face => ({ face, count: dice.filter(die => die === face).length }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || b.face - a.face)
  const faces = groups.map(({ face }) => face)

  switch (groups.map(({ count }) => count).join('')) {
    case '5': return { hand: 'Five of a kind', faces }
    case '41': return { hand: 'Four of a kind', faces: faces.slice(0, 1) }
    case '32': return { hand: 'Full house', faces }
    case '311': return { hand: 'Three of a kind', faces: faces.slice(0, 1) }
    case '221': return { hand: 'Two pair', faces: faces.slice(0, 2) }
    case '2111': return { hand: 'One pair', faces: faces.slice(0, 1) }
    default:
      // Five distinct faces form a straight only if the lowest is 2 or the highest is 5.
      if (faces[4] === 2) return { hand: 'High straight', faces: [] }
      if (faces[0] === 5) return { hand: 'Low straight', faces: [] }
      return { hand: 'Highest single number', faces: faces.slice(0, 1) }
  }
}

// Positive when the left Hand ranks higher, negative when lower, 0 when equal.
export function compareHands (left, right) {
  const byType = HANDS_LOWEST_FIRST.indexOf(left.hand) - HANDS_LOWEST_FIRST.indexOf(right.hand)
  if (byType) return byType
  for (let i = 0; i < left.faces.length; i++) {
    const difference = left.faces[i] - right.faces[i]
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

// Everything a player can Announce, lowest first.
const ANNOUNCEMENTS = HANDS_LOWEST_FIRST.flatMap(hand => facesFor(hand).map(faces => ({ hand, faces })))

// What can be Announced after `previous`, lowest first. Everything, if nothing was Announced yet.
export function higherAnnouncements (previous) {
  return previous ? ANNOUNCEMENTS.filter(announcement => compareHands(announcement, previous) > 0) : ANNOUNCEMENTS
}

// The Announcement with this Hand and these faces, or undefined if there is no such
// Announcement. Takes anything, as a device can send anything.
export function findAnnouncement (hand, faces) {
  if (!Array.isArray(faces)) return undefined
  return ANNOUNCEMENTS.find(announcement => announcement.hand === hand &&
    announcement.faces.length === faces.length &&
    announcement.faces.every((face, index) => face === faces[index]))
}
