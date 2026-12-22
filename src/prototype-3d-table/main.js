// PROTOTYPE, throwaway: a 3D bar table in three.js. See prototype-3d-table.html.
// No tests, no error handling, no abstractions: it only has to answer whether a 3D
// table reads, runs and feels right on a phone.
import * as THREE from 'three'

const VARIANTS = {
  A: 'Bar table, fixed overview',
  B: 'Felt table, turns to the player',
  C: 'Bar table, camera follows the cup'
}
const params = new URLSearchParams(location.search)
const variant = VARIANTS[params.get('variant')] ? params.get('variant') : 'A'
const playerCount = Math.min(8, Math.max(2, Number(params.get('players')) || 5))
const shadows = params.get('shadows') === '1'
const lowRes = params.get('lowres') === '1'
const NAMES = ['Ann', 'Bo', 'Cleo', 'Dilan', 'Eli', 'Fatima', 'Gus', 'Hana']
const FACES = ['9', '10', 'J', 'Q', 'K', 'A']
const FACE_NAMES = ['nine', 'ten', 'jack', 'queen', 'king', 'ace']

// ---- Options and switcher (reload on change: the URL is the state) ----------------

function setParam (key, value) {
  const next = new URLSearchParams(location.search)
  next.set(key, value)
  location.search = next.toString()
}
const keys = Object.keys(VARIANTS)
const cycle = step => setParam('variant', keys[(keys.indexOf(variant) + step + keys.length) % keys.length])
document.getElementById('variant-label').textContent = `${variant} (${VARIANTS[variant]})`
document.getElementById('prev').onclick = () => cycle(-1)
document.getElementById('nextVariant').onclick = () => cycle(1)
addEventListener('keydown', event => {
  if (event.target.closest('input, select, textarea, [contenteditable]')) return
  if (event.key === 'ArrowLeft') cycle(-1)
  if (event.key === 'ArrowRight') cycle(1)
})
const playersSelect = document.getElementById('players')
playersSelect.value = String(playerCount)
playersSelect.onchange = () => setParam('players', playersSelect.value)
const reducedBox = document.getElementById('reduced')
reducedBox.checked = matchMedia('(prefers-reduced-motion: reduce)').matches
const reduced = () => reducedBox.checked
const shadowBox = document.getElementById('shadows')
shadowBox.checked = shadows
shadowBox.onchange = () => setParam('shadows', shadowBox.checked ? '1' : '0')
const lowResBox = document.getElementById('lowres')
lowResBox.checked = lowRes
lowResBox.onchange = () => setParam('lowres', lowResBox.checked ? '1' : '0')

// ---- Renderer, scene, lamp ----------------------------------------------------------

const stage = document.getElementById('stage')
if (!document.createElement('canvas').getContext('webgl2')) {
  throw new Error('This browser has no WebGL 2, which three.js needs to draw the table.')
}
const renderer = new THREE.WebGLRenderer({ antialias: !lowRes })
renderer.setPixelRatio(lowRes ? 1 : Math.min(devicePixelRatio, 2))
renderer.shadowMap.enabled = shadows
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.outputColorSpace = THREE.SRGBColorSpace
stage.prepend(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#0d0805')
scene.fog = new THREE.Fog('#0d0805', 16, 34)
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50)

scene.add(new THREE.AmbientLight('#7a5a3a', 1.4))
scene.add(new THREE.HemisphereLight('#ffe2b0', '#1a0f08', 0.6))
// The lamp over the table, from the top left, as in docs/design.md.
const lamp = new THREE.SpotLight('#ffd9a0', 160, 30, Math.PI / 3.2, 0.6, 1.3)
lamp.position.set(-2.2, 7, 2)
lamp.castShadow = shadows
lamp.shadow.mapSize.set(1024, 1024)
scene.add(lamp, lamp.target)
// A small warm light that follows the cup, so the Turn is where the light is.
const turnLight = new THREE.PointLight('#ffcf80', 6, 3.2, 1.5)
scene.add(turnLight)

const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#120a05', roughness: 1 }))
floor.rotation.x = -Math.PI / 2
floor.position.y = -1.2
floor.receiveShadow = shadows
scene.add(floor)

// ---- Textures drawn on canvases (no image files) ---------------------------------------

function canvasTexture (width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

const woodTexture = canvasTexture(1024, 512, (g, w, h) => {
  g.fillStyle = '#4a2c17'
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * h
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '20,10,4' : '120,80,45'},${0.08 + Math.random() * 0.18})`
    g.lineWidth = 1 + Math.random() * 3
    g.beginPath()
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x / 90 + i) * 6 + Math.sin(x / 23) * 1.5)
    g.stroke()
  }
  // Wear under the lamp.
  const glow = g.createRadialGradient(w * 0.4, h * 0.45, 10, w * 0.4, h * 0.45, w * 0.55)
  glow.addColorStop(0, 'rgba(255,220,170,0.18)')
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, w, h)
})

const feltTexture = canvasTexture(1024, 1024, (g, w, h) => {
  g.fillStyle = '#1d4a33'
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 40000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '90,140,100'},0.08)`
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2)
  }
  g.strokeStyle = 'rgba(235,205,130,0.55)'
  g.lineWidth = 6
  g.setLineDash([22, 16])
  g.beginPath()
  g.arc(w / 2, h / 2, w * 0.3, 0, Math.PI * 2)
  g.stroke()
  g.setLineDash([])
  g.font = 'bold 44px Georgia, serif'
  g.fillStyle = 'rgba(235,205,130,0.6)'
  g.textAlign = 'center'
  g.fillText('THE POT', w / 2, h / 2 + 120)
})

const leatherTexture = canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#4c2319'
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`
    g.fillRect(Math.random() * w, Math.random() * h, 2, 1)
  }
})

const faceInk = ['#1e1208', '#8a1611', '#1d3d8a', '#8a1611', '#1d3d8a', '#1e1208']
const dieMaterials = FACES.map((label, index) => new THREE.MeshStandardMaterial({
  roughness: 0.35,
  map: canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f6ecd6'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = 'rgba(0,0,0,0.18)'
    g.lineWidth = 6
    g.strokeRect(3, 3, w - 6, h - 6)
    g.fillStyle = faceInk[index]
    g.font = `bold ${label === '10' ? 64 : 80}px Georgia, serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(label, w / 2, h / 2 + 4)
  })
}))

// A name plate, brass for the player whose Turn it is.
function plateTexture (name, counters, turn) {
  return canvasTexture(320, 96, (g, w, h) => {
    g.fillStyle = turn ? '#d6ad55' : counters === 0 ? 'rgba(40,30,20,0.75)' : 'rgba(20,12,6,0.85)'
    g.beginPath()
    if (g.roundRect) g.roundRect(4, 4, w - 8, h - 8, 18)
    else g.rect(4, 4, w - 8, h - 8)
    g.fill()
    g.strokeStyle = '#d6ad55'
    g.lineWidth = 4
    g.stroke()
    g.fillStyle = turn ? '#1e1208' : counters === 0 ? '#9c8f7c' : '#f3e6c8'
    g.font = 'bold 40px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(counters === 0 ? `${name} (out)` : name, w / 2, h / 2 + 2)
  })
}

// ---- The table --------------------------------------------------------------------------

const felt = variant === 'B'
const RX = felt ? 3 : 3.6
const RZ = felt ? 3 : 2.6
const table = new THREE.Group()
scene.add(table)

const top = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 1, 0.3, 96),
  new THREE.MeshStandardMaterial({ map: felt ? feltTexture : woodTexture, roughness: felt ? 1 : 0.65 })
)
top.scale.set(RX, 1, RZ)
top.position.y = -0.15
top.receiveShadow = shadows
table.add(top)
const rail = new THREE.Mesh(
  new THREE.TorusGeometry(1, 0.09, 12, 120),
  new THREE.MeshStandardMaterial(felt ? { map: leatherTexture, roughness: 0.7 } : { color: '#2e1a0c', roughness: 0.5 })
)
rail.rotation.x = -Math.PI / 2
rail.scale.set(RX + 0.05, RZ + 0.05, 1.4)
rail.position.y = 0.02
table.add(rail)
const brass = new THREE.MeshStandardMaterial({ color: '#d6ad55', metalness: 0.85, roughness: 0.32 })
const inlay = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 6, 120), brass)
inlay.rotation.x = -Math.PI / 2
inlay.scale.set(RX * 0.9, RZ * 0.9, 1)
inlay.position.y = 0.005
if (!felt) table.add(inlay)

// The Pot in the middle.
const pot = new THREE.Mesh(
  new THREE.LatheGeometry([0, 0.3, 0.42, 0.5, 0.52].map((r, i) => new THREE.Vector2(r, i * 0.05)), 32),
  new THREE.MeshStandardMaterial({ color: '#3a2414', roughness: 0.6, side: THREE.DoubleSide })
)
table.add(pot)
const potCounters = []

// ---- Seats ------------------------------------------------------------------------------

const angleOf = place => Math.PI / 2 + place * (2 * Math.PI / playerCount)
const onEdge = (angle, k, y = 0) => new THREE.Vector3(RX * k * Math.cos(angle), y, RZ * k * Math.sin(angle))
const counterGeometry = new THREE.CylinderGeometry(0.13, 0.13, 0.05, 24)

const players = NAMES.slice(0, playerCount).map((name, place) => {
  const angle = angleOf(place)
  const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: plateTexture(name, 3, false) }))
  plate.scale.set(1.25, 0.375, 1)
  plate.position.copy(onEdge(angle, 1.14, 0.35))
  table.add(plate)
  const stack = new THREE.Group()
  const side = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(0.55)
  stack.position.copy(onEdge(angle, 0.84)).add(side)
  table.add(stack)
  const player = { name, angle, plate, stack, counters: 0 }
  for (let i = 0; i < 3; i++) addCounter(player)
  return player
})

function addCounter (player) {
  const counter = new THREE.Mesh(counterGeometry, brass)
  counter.position.y = 0.025 + player.stack.children.length * 0.052
  counter.castShadow = shadows
  player.stack.add(counter)
  player.counters++
}

// ---- The cup and dice, which travel together from seat to seat ---------------------------

const hand = new THREE.Group()
table.add(hand)
// The cup tilts on its back edge for a peek, so its mouth opens towards the holder.
const pivot = new THREE.Group()
pivot.position.z = -0.5
hand.add(pivot)
const cup = new THREE.Group()
cup.position.z = 0.5
pivot.add(cup)
const cupBody = new THREE.Mesh(
  new THREE.LatheGeometry([[0.5, 0], [0.48, 0.05], [0.42, 0.7], [0.4, 0.75], [0, 0.75]].map(([r, y]) => new THREE.Vector2(r, y)), 40),
  new THREE.MeshStandardMaterial({ map: leatherTexture, roughness: 0.75, side: THREE.DoubleSide })
)
cupBody.castShadow = shadows
const stitch = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.018, 6, 40), brass)
stitch.rotation.x = Math.PI / 2
stitch.position.y = 0.1
cup.add(cupBody, stitch)

const SIZE = 0.22
const UP = new THREE.Vector3(0, 1, 0)
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(v => new THREE.Vector3(...v))
const underCup = Array.from({ length: 5 }, (_, i) => {
  const a = i * 2 * Math.PI / 5
  return new THREE.Vector3(Math.cos(a) * 0.24, SIZE / 2, Math.sin(a) * 0.24)
})
const openSlot = i => new THREE.Vector3((i - 2) * 0.3, SIZE / 2, -0.85)
const dieGeometry = new THREE.BoxGeometry(SIZE, SIZE, SIZE)
const dice = underCup.map(position => {
  const mesh = new THREE.Mesh(dieGeometry, dieMaterials)
  mesh.position.copy(position)
  mesh.castShadow = shadows
  hand.add(mesh)
  return { mesh, face: 0, open: false, slot: null }
})

function faceUp (face, yaw = Math.random() * Math.PI * 2) {
  const q = new THREE.Quaternion().setFromUnitVectors(NORMALS[face], UP)
  return new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(q)
}

// ---- Animation helpers -------------------------------------------------------------------

const tweens = new Set()
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
const easeOut = t => 1 - (1 - t) ** 3
function tween (ms, fn, ease = easeInOut) {
  if (reduced() || ms === 0) { fn(1); return Promise.resolve() }
  return new Promise(resolve => tweens.add({ start: performance.now(), ms, fn, ease, resolve }))
}
const wait = ms => reduced() ? Promise.resolve() : new Promise(resolve => setTimeout(resolve, ms))

// ---- Camera per variant -----------------------------------------------------------------

const look = new THREE.Vector3()
function overview (pitchDegrees, target) {
  const vertical = THREE.MathUtils.degToRad(camera.fov / 2)
  const horizontal = Math.atan(Math.tan(vertical) * camera.aspect)
  const halfWidth = RX * 1.32
  const halfDepth = RZ * 1.32
  const distance = Math.max(halfWidth / Math.tan(horizontal), halfDepth / Math.tan(vertical) * 0.9)
  const pitch = THREE.MathUtils.degToRad(pitchDegrees)
  return { position: new THREE.Vector3(0, Math.sin(pitch) * distance, Math.cos(pitch) * distance).add(target), target }
}
function cameraFor (place, wide = false) {
  if (variant === 'A' || wide) return overview(52, new THREE.Vector3(0, 0, 0.1))
  if (variant === 'B') return overview(40, new THREE.Vector3(0, 0, 0.6))
  // C: behind the holder's shoulder, looking across the cup into the table.
  const angle = players[place].angle
  const position = onEdge(angle, 1.75, 2.7)
  const target = onEdge(angle, 0.35, 0)
  return { position, target }
}
function moveCamera (place, wide, ms = 900) {
  const from = { position: camera.position.clone(), target: look.clone() }
  const to = cameraFor(place, wide)
  return tween(ms, t => {
    camera.position.lerpVectors(from.position, to.position, t)
    look.lerpVectors(from.target, to.target, t)
  })
}

// ---- Game state for the prototype ----------------------------------------------------------

const state = { turn: 0, cupDown: true, busy: false, last: 'Press Roll to start.', winner: null }
const active = () => players.filter(p => p.counters > 0)
const nextActive = place => {
  for (let step = 1; step <= playerCount; step++) {
    const other = (place + step) % playerCount
    if (players[other].counters > 0) return other
  }
  return place
}

function placeHand (place) {
  const angle = players[place].angle
  hand.position.copy(onEdge(angle, 0.66))
  hand.rotation.y = Math.atan2(Math.cos(angle) * RZ, Math.sin(angle) * RX)
}
function refreshPlates () {
  players.forEach((p, place) => {
    p.plate.material.map.dispose()
    p.plate.material.map = plateTexture(p.name, p.counters, place === state.turn && !state.winner)
  })
}

async function slideTo (place) {
  const from = players[state.turn].angle
  let to = players[place].angle
  while (to <= from) to += Math.PI * 2
  state.turn = place
  refreshPlates()
  const turnTable = variant === 'B' ? turnTableTo(place) : Promise.resolve()
  await Promise.all([
    tween(900, t => {
      const angle = from + (to - from) * t
      hand.position.copy(onEdge(angle, 0.66))
      hand.rotation.y = Math.atan2(Math.cos(angle) * RZ, Math.sin(angle) * RX)
    }),
    turnTable,
    variant === 'C' ? moveCamera(place, false) : null
  ])
}

// B: the table turns so the player with the cup sits in front.
function turnTableTo (place) {
  const from = table.rotation.y
  let to = place * (2 * Math.PI / playerCount)
  while (to - from > Math.PI) to -= Math.PI * 2
  while (to - from < -Math.PI) to += Math.PI * 2
  return tween(900, t => { table.rotation.y = from + (to - from) * t })
}

async function shake (rolled) {
  rolled.forEach(d => { d.mesh.visible = false })
  await tween(180, t => { cup.position.y = 0.3 * t }, easeOut)
  await tween(650, t => {
    cup.position.x = Math.sin(t * 38) * 0.06 * (1 - t)
    cup.position.z = 0.5 + Math.cos(t * 31) * 0.05 * (1 - t)
  }, t => t)
  for (const d of rolled) {
    d.face = Math.floor(Math.random() * 6)
    d.open = false
    d.slot = null
    d.mesh.position.copy(underCup[dice.indexOf(d)])
    d.mesh.quaternion.copy(faceUp(d.face))
    d.mesh.visible = true
  }
  await tween(110, t => { cup.position.y = 0.3 * (1 - t) }, t => t * t)
  cup.position.set(0, 0, 0.5)
}

const describe = list => list.map(d => FACE_NAMES[d.face]).join(', ')

const actions = {
  async roll () {
    await shake(dice)
    state.cupDown = true
    state.last = `${players[state.turn].name} rolled the dice under the cup.`
  },
  async peek () {
    if (!state.cupDown) return
    await tween(450, t => { pivot.rotation.x = -1.05 * t })
    await wait(1100)
    await tween(350, t => { pivot.rotation.x = -1.05 * (1 - t) })
    state.last = `${players[state.turn].name} peeked: ${describe(dice.filter(d => !d.open))}.`
  },
  async accept () {
    const next = nextActive(state.turn)
    const from = players[state.turn].name
    await slideTo(next)
    state.last = `${players[next].name} accepted the cup from ${from}.`
  },
  async open () {
    const die = dice.find(d => !d.open)
    if (!die) return
    const slot = dice.filter(d => d.open).length
    die.open = true
    die.slot = slot
    die.face = Math.floor(Math.random() * 6)
    const start = die.mesh.position.clone()
    const end = openSlot(slot)
    const target = faceUp(die.face, (Math.random() - 0.5) * 0.4)
    const axis = new THREE.Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5).normalize()
    await tween(160, t => { cup.position.y = 0.12 * t })
    await tween(1000, t => {
      die.mesh.position.lerpVectors(start, end, t)
      die.mesh.position.y = SIZE / 2 + Math.sin(Math.PI * Math.min(1, t * 1.25)) * 0.7 + (t > 0.8 ? Math.sin((t - 0.8) * 5 * Math.PI) * 0.05 : 0)
      die.mesh.quaternion.setFromAxisAngle(axis, (1 - t) * Math.PI * 5).multiply(target)
    }, easeOut)
    await tween(120, t => { cup.position.y = 0.12 * (1 - t) })
    state.last = `${players[state.turn].name} made an open roll: ${FACE_NAMES[die.face]}.`
  },
  async hidden () {
    const rolled = dice.filter(d => !d.open).slice(0, 2)
    await shake(rolled)
    state.last = `${players[state.turn].name} made a hidden roll of ${rolled.length} dice.`
  },
  async challenge () {
    if (!state.cupDown) return
    const challenger = state.turn
    const loser = Math.random() < 0.5 ? challenger : [...players.keys()].reverse().find(p => p !== challenger && players[p].counters > 0 && nextActive(p) === challenger) ?? challenger
    state.cupDown = false
    const lift = Promise.all([
      variant === 'C' ? moveCamera(challenger, true) : null,
      tween(2000, t => { cup.position.y = 1.3 * t; cup.position.x = 0.7 * t }, easeOut)
    ])
    await wait(1450)
    await dropCounter(players[loser])
    await lift
    if (players[loser].counters === 0 && active().length === 1) state.winner = active()[0]
    refreshPlates()
    state.loser = loser
    state.last = `${players[challenger].name} challenged. The dice show ${describe(dice)}. ${players[loser].name} puts a counter in the pot.` +
      (state.winner ? ` ${state.winner.name} wins the game.` : '')
  },
  async next () {
    if (state.cupDown || state.winner) return
    const starter = players[state.loser]?.counters > 0 ? state.loser : nextActive(state.loser ?? state.turn)
    dice.forEach((d, i) => { d.open = false; d.mesh.position.copy(underCup[i]) })
    await tween(500, t => { cup.position.y = 1.3 * (1 - t); cup.position.x = 0.7 * (1 - t) })
    state.cupDown = true
    if (starter !== state.turn) await slideTo(starter)
    if (variant === 'C') await moveCamera(starter, false, 600)
    state.last = `${players[starter].name} starts the next round.`
  }
}

async function dropCounter (player) {
  const counter = player.stack.children.at(-1)
  if (!counter) return
  player.counters--
  const start = new THREE.Vector3()
  counter.getWorldPosition(start)
  table.worldToLocal(start)
  table.attach(counter)
  const end = new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.06 + potCounters.length * 0.02, (Math.random() - 0.5) * 0.3)
  potCounters.push(counter)
  await tween(900, t => {
    counter.position.lerpVectors(start, end, t)
    counter.position.y += Math.sin(Math.PI * t) * 1.1
    counter.rotation.x = t * Math.PI * 3
  }, easeInOut)
  counter.rotation.set(0, Math.random(), 0)
}

// ---- Controls --------------------------------------------------------------------------

const buttons = [...document.querySelectorAll('#controls button[data-action]')]
async function run (name) {
  if (state.busy) return
  state.busy = true
  render()
  await actions[name]()
  state.busy = false
  render()
}
for (const button of buttons) {
  if (button.dataset.action !== 'auto') button.onclick = () => run(button.dataset.action)
}
let auto = false
const autoButton = document.querySelector('[data-action="auto"]')
autoButton.onclick = async () => {
  auto = !auto
  autoButton.textContent = auto ? 'Stop' : 'Auto-play'
  const script = ['roll', 'peek', 'accept', 'open', 'hidden', 'accept', 'peek', 'challenge', 'next']
  // eslint-disable-next-line no-unmodified-loop-condition -- the Stop button changes it
  while (auto) {
    for (const name of script) {
      if (!auto) break
      if (state.winner) location.reload()
      await run(name)
      await wait(400)
    }
  }
}

// ---- Readout of the full state -------------------------------------------------------------

const caption = document.getElementById('caption')
const stateBox = document.getElementById('state')
let fps = 0
function render () {
  caption.textContent = state.last
  buttons.forEach(b => { if (b.dataset.action !== 'auto') b.disabled = state.busy })
  const info = renderer.info.render
  stateBox.textContent = [
    `variant   ${variant} (${VARIANTS[variant]})`,
    `turn      ${players[state.turn].name}${state.winner ? `  (winner: ${state.winner.name})` : ''}`,
    `cup       ${state.cupDown ? 'down' : 'lifted'}`,
    `dice      ${dice.map(d => `${FACES[d.face]}${d.open ? '(open)' : ''}`).join(' ')}`,
    `counters  ${players.map(p => `${p.name} ${p.counters}`).join(', ')}  pot ${potCounters.length}`,
    `fps       ${fps}   draw calls ${info.calls}   triangles ${info.triangles}`,
    `canvas    ${renderer.domElement.width}×${renderer.domElement.height} px at ratio ${renderer.getPixelRatio()}`,
    `browser   ${navigator.userAgent}`,
    `options   reduced motion ${reduced()}, shadows ${shadows}, low res ${lowRes}`
  ].join('\n')
}

// ---- Loop --------------------------------------------------------------------------------

function resize () {
  const { clientWidth: w, clientHeight: h } = stage
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  const view = cameraFor(state.turn)
  camera.position.copy(view.position)
  look.copy(view.target)
}
addEventListener('resize', resize)

let frames = 0
let since = performance.now()
const handWorld = new THREE.Vector3()
renderer.setAnimationLoop(now => {
  for (const t of tweens) {
    const p = Math.min(1, (now - t.start) / t.ms)
    t.fn(t.ease(p))
    if (p >= 1) { tweens.delete(t); t.resolve() }
  }
  hand.getWorldPosition(handWorld)
  turnLight.position.set(handWorld.x, 1.4, handWorld.z)
  camera.lookAt(look)
  renderer.render(scene, camera)
  frames++
  if (now - since >= 1000) {
    fps = Math.round(frames * 1000 / (now - since))
    frames = 0
    since = now
    render()
  }
})

placeHand(0)
dice.forEach(d => { d.face = Math.floor(Math.random() * 6); d.mesh.quaternion.copy(faceUp(d.face)) })
if (variant === 'B') table.rotation.y = 0
refreshPlates()
resize()
render()
window.prototypeStarted = true
