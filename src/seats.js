// The keys of this browser's seats in each Session, kept so that reopening the link gets
// the seat back. A browser can refuse to keep anything: then a seat lasts as long as the page.
const itemFor = code => `liars-dice-seat-${code}`

// Whether this browser lets the page keep anything, and so the key of a seat. It may refuse
// to let the page look, or only to save: when a player blocks site data, in some private
// windows, or when the storage is full.
export function canKeepSeats () {
  try {
    localStorage.setItem('liars-dice-check', '1')
    localStorage.removeItem('liars-dice-check')
    return true
  } catch {
    return false
  }
}

// 16 random bytes as base64url, which nobody can guess.
export function newKey () {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

// The latest first. There is more than one if a Join waits for its answer or never got
// one. A key whose seat is gone stays until the browser gets another seat in the Session,
// or a page is told that it was taken away.
export function savedKeys (code) {
  try {
    const keys = JSON.parse(localStorage.getItem(itemFor(code)))
    return Array.isArray(keys) ? keys : []
  } catch {
    return []
  }
}

// Returns false if the browser did not keep them, also when it lets the page save other
// things: its storage may be almost full.
export function saveKeys (code, keys) {
  try {
    if (keys.length) localStorage.setItem(itemFor(code), JSON.stringify(keys))
    else localStorage.removeItem(itemFor(code))
    return true
  } catch {
    return false
  }
}

// Returns all keys for the Session, also if the browser did not keep this one, and
// whether it did.
export function addKey (code, key) {
  const keys = [key, ...savedKeys(code).filter(saved => saved !== key)]
  return { keys, kept: saveKeys(code, keys) }
}

// For a key this page had before: it comes after those that other tabs may have saved
// since, which are newer. Returns false if the browser did not keep it.
export function keepKey (code, key) {
  const keys = savedKeys(code)
  return keys.includes(key) || saveKeys(code, [...keys, key])
}

// Leaves the keys that other tabs have saved.
export function dropKeys (code, keys) {
  saveKeys(code, savedKeys(code).filter(saved => !keys.includes(saved)))
}

// The keys of seats in a Session that a page of this browser was told the Host took away,
// kept apart from those of its seats. They only let a removed player watch a Game and be
// told why, so they do not decide whether a Join that got no answer is sent again. Kept until
// the browser has a place in the Session again.
const removalsItemFor = code => `liars-dice-removed-${code}`

export function savedRemovals (code) {
  try {
    const keys = JSON.parse(localStorage.getItem(removalsItemFor(code)))
    return Array.isArray(keys) ? keys : []
  } catch {
    return []
  }
}

function saveRemovals (code, keys) {
  try {
    if (keys.length) localStorage.setItem(removalsItemFor(code), JSON.stringify(keys))
    else localStorage.removeItem(removalsItemFor(code))
  } catch {}
}

export function addRemovals (code, keys) {
  saveRemovals(code, [...new Set([...keys, ...savedRemovals(code)])])
}

// Leaves those that other tabs have saved since.
export function dropRemovals (code, keys) {
  saveRemovals(code, savedRemovals(code).filter(saved => !keys.includes(saved)))
}

// Numbers the pages of this browser in the order they are opened or last joined, so that
// the server can leave a seat with the latest. The time tells apart tabs that open
// together, before either sees what the other has saved, and chance does so within a
// millisecond. What is saved keeps the order if the clock is set back.
export function nextOpening () {
  let last = 0
  try {
    last = Number.parseInt(localStorage.getItem('liars-dice-openings')) || 0
  } catch {}
  const opening = Math.max(Date.now() * 1000, last + 1) + Math.floor(Math.random() * 1000)
  try {
    localStorage.setItem('liars-dice-openings', opening)
  } catch {}
  return opening
}
