<template>
  <table>
    <caption>Scoreboard</caption>
    <thead>
      <tr>
        <th scope="col">Player</th>
        <th scope="col">Games won</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="player in players" :key="player.name">
        <th scope="row">{{ player.name }}</th>
        <td>{{ player.gamesWon }}</td>
      </tr>
    </tbody>
  </table>
</template>

<script>
// Games won in this Session, in play order. A removed player is no longer in it.
export default {
  name: 'ScoreBoard',
  computed: {
    players () {
      return this.$store.state.session.session.players.filter(player => !player.removed)
    }
  }
}
</script>

<style scoped>
table {
  width: 100%;
  margin: 1.5rem 0;
  border-collapse: collapse;
}

caption {
  margin-bottom: 0.5rem;
  font-size: 1.25rem;
  font-weight: 700;
  text-align: start;
}

th,
td {
  padding: 0.5rem 0;
  border-bottom: 1px solid #8a8a8a;
  text-align: start;
}

th:last-child,
td {
  padding-inline-start: 1rem;
  text-align: end;
}

tbody th {
  font-weight: 400;
}
</style>
