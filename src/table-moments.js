// The physical moments that a change of the Game shows, from the Game as this page had it
// `before`: { name, face } for each, or none. Only a change of one step has one; a player
// who was away for more sees only how things are now.
export function momentsBetween (before, game) {
  // A Challenge is the only way from an Announcement to a result.
  if (before.phase === 'respond' && game.result) return [{ name: 'cup-lift' }, { name: 'counter-drop' }]
  // The starter's throw is a hidden one of all five dice.
  if (before.phase === 'roll' && game.phase === 'announce' && !game.announcement) return [{ name: 'cup-slam' }]
  const thrown = before.rerolls?.length ?? 0
  const reroll = game.rerolls?.[thrown]
  if (before.phase !== 'announce' || game.phase !== 'announce' || before.turn !== game.turn || !reroll ||
    game.rerolls.length !== thrown + 1) return []
  return reroll.type === 'open' ? [{ name: 'die-tumble', face: reroll.faces[0] }] : [{ name: 'cup-slam' }]
}
