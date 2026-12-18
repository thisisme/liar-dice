// The sounds of the table, made for this project: each is put together here from noise
// and tones with the Web Audio API, so there are no sound files. A browser plays sound only
// once the player has touched the page or pressed a key on it, so the sounds start then.

const MUTED_ITEM = 'liars-dice-muted'

// Each player's own choice, kept in this browser. One that cannot keep it mutes until the
// page closes.
let muted = false
try {
  muted = localStorage.getItem(MUTED_ITEM) === 'yes'
} catch {}

let context = null
// Everything goes through here, so that muting also silences a sound that is playing.
let volume = null
let noise = null

export function isMuted () {
  return muted
}

export function setMuted (mute) {
  muted = mute
  if (volume) volume.gain.value = mute ? 0 : 1
  try {
    if (mute) localStorage.setItem(MUTED_ITEM, 'yes')
    else localStorage.removeItem(MUTED_ITEM)
  } catch {}
}

// Starts the sound at the player's first touch or key press: browsers allow it only then.
// Safari counts only some of these events, Chrome others.
function wake () {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext
  if (!AudioContext) return
  if (!context) {
    context = new AudioContext()
    volume = context.createGain()
    volume.gain.value = muted ? 0 : 1
    volume.connect(context.destination)
    // Two seconds: the longest burst, 1.35 s, fits from any start in its first half second.
    noise = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate)
    const samples = noise.getChannelData(0)
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1
  }
  if (context.state !== 'running') context.resume().catch(() => {})
}

export function listenForPlayer () {
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    addEventListener(type, wake, { capture: true, passive: true })
  }
}

// A burst of noise through a filter, `at` seconds after `start`: knocks, clicks and scrapes.
function burst (start, at, { frequency, q = 1, type = 'bandpass', gain, attack = 0.002, decay }) {
  const source = context.createBufferSource()
  source.buffer = noise
  const filter = context.createBiquadFilter()
  filter.type = type
  filter.frequency.value = frequency
  filter.Q.value = q
  const envelope = context.createGain()
  const time = start + at
  envelope.gain.setValueAtTime(0.0001, time)
  envelope.gain.exponentialRampToValueAtTime(gain, time + attack)
  envelope.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay)
  source.connect(filter).connect(envelope).connect(volume)
  source.start(time, Math.random() * 0.5)
  source.stop(time + attack + decay + 0.05)
}

// A ringing tone, falling to `to` Hz if given: the thud of leather on wood, the ring of brass.
function tone (start, at, { frequency, to, gain, decay }) {
  const oscillator = context.createOscillator()
  const time = start + at
  oscillator.frequency.setValueAtTime(frequency, time)
  if (to) oscillator.frequency.exponentialRampToValueAtTime(to, time + decay)
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0.0001, time)
  envelope.gain.exponentialRampToValueAtTime(gain, time + 0.003)
  envelope.gain.exponentialRampToValueAtTime(0.0001, time + decay)
  oscillator.connect(envelope).connect(volume)
  oscillator.start(time)
  oscillator.stop(time + decay + 0.05)
}

// Each sound keeps time with its picture in `TableMoment.vue`.
const SOUNDS = {
  // Dice rattle in the cup, muffled by the leather, until it slams down at 0.6 s.
  'cup-slam' (start) {
    for (let knock = 0; knock < 9; knock++) {
      burst(start, 0.06 + knock * 0.055 + Math.random() * 0.02, { frequency: 1800 + Math.random() * 900, q: 4, gain: 0.25, decay: 0.035 })
    }
    tone(start, 0.6, { frequency: 120, to: 45, gain: 0.9, decay: 0.28 })
    burst(start, 0.6, { frequency: 500, type: 'lowpass', gain: 0.7, decay: 0.12 })
  },
  // One die knocks on the wood three times as it tumbles to a stop.
  'die-tumble' (start) {
    for (const [at, gain] of [[0.35, 0.6], [0.65, 0.4], [0.8, 0.2]]) {
      burst(start, at, { frequency: 3200, q: 3, gain, decay: 0.04 })
      tone(start, at, { frequency: 760, gain: gain * 0.4, decay: 0.06 })
    }
  },
  // The cup leaves the table with a soft knock and a slow brush of leather.
  'cup-lift' (start) {
    burst(start, 0.45, { frequency: 300, type: 'lowpass', gain: 0.25, decay: 0.08 })
    burst(start, 0.5, { frequency: 700, q: 0.8, gain: 0.12, attack: 0.4, decay: 0.9 })
  },
  // A brass Counter lands in the Pot after the cup has lifted, and bounces once.
  'counter-drop' (start) {
    for (const [at, gain] of [[1.18, 0.35], [1.33, 0.15]]) {
      for (const [frequency, decay] of [[2093, 0.4], [3360, 0.3], [4710, 0.18]]) tone(start, at, { frequency, gain: gain / 2, decay })
      burst(start, at, { frequency: 6000, q: 2, gain: gain / 2, decay: 0.02 })
    }
  }
}

// Plays the sound of a moment, unless the player muted them or has not touched the page yet.
export function playSound (name) {
  if (muted || context?.state !== 'running') return
  SOUNDS[name](context.currentTime)
}
