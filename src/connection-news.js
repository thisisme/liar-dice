export const removedText = ({ name }) => `${name} was removed from the game.`

// What changed in who is in the Session, who is connected and who is Host, as sentences for
// screen readers. None when nothing did. `before` and `players` are the players of one
// Session, `you` is a place.
export function connectionNews (before, players, you) {
  const news = before.filter(({ name }) => !players.some(player => player.name === name))
    .map(({ name }) => `${name} is no longer in the session.`)
  players.forEach((player, place) => {
    const was = before.find(({ name }) => name === player.name)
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
