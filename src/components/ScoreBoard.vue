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
// Games won in this Session, in play order. A removed player is no longer in it, and one
// who joined once the Game was over is not in it before the next.
export default {
  name: 'ScoreBoard',
  computed: {
    players () {
      const { players, game } = this.$store.state.session.session
      const inOrder = game?.order?.map(place => players[place]) ?? players
      return inOrder.filter(player => !player.removed && !player.nextGame)
    }
  }
}
</script>

<style scoped>
/* The bar's chalkboard, in a wooden frame */
table {
  width: 100%;
  margin: 1.5rem 0;
  border: 0.5rem solid #5a3820;
  border-collapse: collapse;
  background: #222927;
  box-shadow: 0 3px 8px rgb(0 0 0 / 55%);
  color: #f1efe6;
}

caption {
  margin-bottom: 0.5rem;
  font-size: 1.375rem;
  font-weight: 700;
  text-align: start;
}

th,
td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid rgb(241 239 230 / 35%);
  text-align: start;
}

th:last-child,
td {
  text-align: end;
}

tbody th {
  font-weight: 400;
}

tbody tr:last-child > * {
  border-bottom: none;
}
</style>
