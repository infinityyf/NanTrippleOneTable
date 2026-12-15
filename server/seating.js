// Pure room policy, shared with the host's confirmation preview. Only move
// players whose old seats do not exist on the new board. Observers stay put.
export function seatChanges(members, maxPlayers) {
  const taken = new Set(members.map((p) => p.seat))
  const free = Array.from({ length: maxPlayers }, (_, i) => i + 1).filter((n) => !taken.has(n))
  return members
    .filter((p) => p.seat > maxPlayers)
    .sort((a, b) => a.seat - b.seat)
    .map(({ id, name, seat }) => ({ id, name, from: seat, to: free.shift() ?? null }))
}
