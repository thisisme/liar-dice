<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      ref="input"
      type="text"
      :value="modelValue"
      v-bind="$attrs"
      :aria-invalid="error ? 'true' : null"
      :aria-describedby="error ? `${id}-error` : null"
      @input="$emit('update:modelValue', $event.target.value)"
    >
    <p v-if="error" :id="`${id}-error`" class="field-error">{{ error }}</p>
  </div>
</template>

<script>
// A labelled text input. A refusal is shown under it and read out with it.
export default {
  name: 'TextField',
  inheritAttrs: false,
  props: {
    id: { type: String, required: true },
    label: { type: String, required: true },
    modelValue: { type: String, default: '' },
    error: { type: String, default: null }
  },
  emits: ['update:modelValue'],
  methods: {
    focus () {
      this.$refs.input.focus()
    }
  }
}
</script>
