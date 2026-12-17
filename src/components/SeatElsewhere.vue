<template>
  <main>
    <h1 ref="heading" tabindex="-1">Liar's Dice</h1>
    <p class="banner" role="alert">
      You opened this session in another tab or window. Reload this page to play here instead.
    </p>
  </main>
</template>

<script>
// What is left in a tab once another one has its seat.
export default {
  name: 'SeatElsewhere',
  mounted () {
    // What had focus is gone.
    this.$refs.heading.focus()
  }
}
</script>
