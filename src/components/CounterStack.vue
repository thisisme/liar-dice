<template>
  <!-- Only a picture: the text next to it says how many -->
  <span class="stack" aria-hidden="true">
    <img v-for="counter in count" :key="counter" :src="COUNTER" alt="">
  </span>
</template>

<script>
import COUNTER from '../assets/table/counter.svg'

// A row of brass Counters, as many as `count`.
export default {
  name: 'CounterStack',
  props: {
    count: { type: Number, required: true }
  },
  created () {
    this.COUNTER = COUNTER
  }
}
</script>

<style scoped>
.stack {
  display: inline-flex;
  vertical-align: middle;
}

img {
  width: 1.25rem;
  height: 1.25rem;
}

img + img {
  margin-inline-start: -0.375rem;
}
</style>
