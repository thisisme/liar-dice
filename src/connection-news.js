export const removedText = ({ name }) => `${name} was removed from the game.`

// What changed in who is in the Session, who is connected and who is Host, as sentences for
// screen readers. None when nothing did. `before` and `players` are the players of one
// Session, `you` is a place. During a Game a player keeps their place, and a removed player's
// name can be that of one seated after them.
export function connectionNews (before, players, you) {
  const news = before.filter(({ name }) => !players.some(player => player.name === name))
    .map(({ name }) => `${name} is no longer in the session.`)
  players.forEach((player, place) => {
    const was = before[place]?.name === player.name ? before[place] : before.find(({ name }) => name === player.name)
    if (player.disconnected && !was?.disconnected) news.push(`${player.name} is disconnected.`)
    if (player.removed && !was?.removed) news.push(removedText(player))
    if (was?.disconnected && !player.disconnected && !player.removed && place !== you) news.push(`${player.name} is back.`)
  })
  const host = players.findIndex(player => player.host)
  if (before.find(player => player.host).name !== players[host].name) {
    news.push(host === you ? 'You are now the host.' : `${players[host].name} is now the host.`)
  }
  return news
}

// What changed in who watches the Game, as sentences for screen readers. `observers` are
// those of one Game, `place` is this device's place among them, if it has one. Once the Game
// is `over`, those who join are in the next one.
export function watchingNews (before, observers, place, over = false) {
  return observers.flatMap((observer, index) => {
    if (index === place) return []
    const was = before.find(({ name }) => name === observer.name)
    if (!was) return [over ? `${observer.name} joins the next game.` : `${observer.name} is watching.`]
    if (observer.disconnected && !was.disconnected) return [`${observer.name} is disconnected.`]
    if (was.disconnected && !observer.disconnected) return [`${observer.name} is back.`]
    return []
  })
}
