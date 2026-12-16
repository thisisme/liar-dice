// The key of this browser's seat in each Session, kept so that reopening the link gets
// the seat back. A browser can refuse to keep anything: then a seat lasts as long as the page.
const itemFor = code => `liars-dice-seat-${code}`

export function savedKey (code) {
  try {
    return localStorage.getItem(itemFor(code))
  } catch {
    return null
  }
}

export function saveKey (code, key) {
  try {
    localStorage.setItem(itemFor(code), key)
  } catch {}
}

export function forgetKey (code) {
  try {
    localStorage.removeItem(itemFor(code))
  } catch {}
}
