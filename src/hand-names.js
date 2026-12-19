// How dice and Hands are named on screen and read out.
export const FACE_NAMES = { 1: 'Nine', 2: 'Ten', 3: 'Jack', 4: 'Queen', 5: 'King', 6: 'Ace' }

export function describeDice (dice) {
  return dice.map(face => FACE_NAMES[face]).join(', ')
}

// A Hand with the Kickers it names, if any: "Three of a kind, Tens, with King and Nine".
export function describeHand ({ hand, faces, kickers = [] }) {
  const named = kickers.map(face => FACE_NAMES[face])
  const others = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0]
  return others ? `${describeFaces(hand, faces)}, with ${others}` : describeFaces(hand, faces)
}

function describeFaces (hand, faces) {
  const [first, second] = faces.map(face => FACE_NAMES[face])
  switch (hand) {
    case 'Low straight':
    case 'High straight': return hand
    case 'Highest single number': return `${hand}, ${first}`
    case 'Two pair': return `${hand}, ${first}s and ${second}s`
    case 'Full house': return `${hand}, three ${first}s and two ${second}s`
    default: return `${hand}, ${first}s`
  }
}
