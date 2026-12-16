// What changed in who is connected and who is Host, as text for screen readers. Empty
// when nothing did. `before` and `players` are the players of one Session, `you` is a place.
export function connectionNews (before, players, you) {
  const news = []
  players.forEach((player, place) => {
    const was = before.find(({ name }) => name === player.name)
    if (!was) return
    if (player.disconnected && !was.disconnected) news.push(`${player.name} is disconnected.`)
    if (was.disconnected && !player.disconnected && place !== you) news.push(`${player.name} is back.`)
  })
  const host = players.findIndex(player => player.host)
  if (before.find(player => player.host).name !== players[host].name) {
    news.push(host === you ? 'You are now the host.' : `${players[host].name} is now the host.`)
  }
  return news.join(' ')
}
