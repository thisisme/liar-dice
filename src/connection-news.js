// Why a player is out for good: the Host removed them, or they were dropped for being away.
export const removedText = ({ name, dropped }) =>
  dropped ? `${name} was dropped from the game after being away for a whole round.` : `${name} was removed from the game.`

// Who joined the next Game since `before`, once this one is over, as sentences for screen
// readers. Players keep their places, and those who join come last.
export function nextGameNews (before, players, you) {
  return players.flatMap(({ name, nextGame }, place) =>
    nextGame && place !== you && !before[place]?.nextGame ? [`${name} joins the next game.`] : []
  )
}

// What changed in who is in the Session, who is connected and who is Host, as sentences for
// screen readers. None when nothing did. `before` and `players` are the players of one
// Session, `you` is a place. During a Game a player keeps their place, unless they were
// removed and a newcomer took it. A removed player's name can be that of one seated later.
export function connectionNews (before, players, you) {
  // A removed player's place can be taken by a newcomer: their removal was said already.
  const news = before.filter(({ name, removed }) => !removed && !players.some(player => player.name === name))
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
// those of one Game, `place` is this device's place among them, if it has one. An Observer
// who is no longer one and not a player either was removed by the Host: one who is seated,
// or in the next Game, is a player of the Session.
export function watchingNews (before, observers, place, players) {
  const removed = before.filter(({ name }) =>
    !observers.some(observer => observer.name === name) && !players.some(player => player.name === name && !player.removed)
  ).map(({ name }) => `${name} was removed from watching the game.`)
  return [...removed, ...observers.flatMap((observer, index) => {
    if (index === place) return []
    const was = before.find(({ name }) => name === observer.name)
    if (!was) return [`${observer.name} is watching.`]
    if (observer.disconnected && !was.disconnected) return [`${observer.name} is disconnected.`]
    if (was.disconnected && !observer.disconnected) return [`${observer.name} is back.`]
    return []
  })]
}
