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

// Numbers the pages of this browser in the order they are opened, so that the server can
// leave a seat with the latest.
export function nextOpening () {
  let opening = 1
  try {
    opening = (Number.parseInt(localStorage.getItem('liars-dice-openings')) || 0) + 1
    localStorage.setItem('liars-dice-openings', opening)
  } catch {}
  return opening
}
