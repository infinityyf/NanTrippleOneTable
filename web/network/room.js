// Both the HTTP receipt and the live stream may deliver the same change.
// A missing predecessor requires a full read. Never guess across a gap.
export function applyRoomChange(room, update) {
  if (!room || room.id !== update.roomId) return null
  if (update.kind === 'chat') {
    const last = room.messages[room.messages.length - 1]?.id ?? null
    if (last !== null && update.message.id <= last) return room
    if (last !== update.previous) return null
    return { ...room, messages: [...room.messages.slice(-59), update.message] }
  }
  const { revision } = update
  if (revision <= room.revision) return room
  if (room.revision !== update.previous || room.matchId) return null
  if (update.kind === 'bots') return { ...room, revision, bots: update.bots }
  if (update.kind !== 'seat' || !room.members.some(p => p.id === update.uid)) return null
  const members = room.members.map(p => p.id === update.uid
    ? { ...p, seat: update.seat, ready: update.seat !== null }
    : p)
  return { ...room, revision, members }
}
