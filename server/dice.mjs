export function rollFive (rollDie) {
  return Array.from({ length: 5 }, () => rollDie())
}
