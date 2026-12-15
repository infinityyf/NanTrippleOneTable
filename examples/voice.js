// Optional driver hook. Seats on both axes include bots and may be non-contiguous.
export function voice(state, seats) {
  return {
    channel: state.meeting ? 'meeting' : 'floor',
    rows: seats.map((from) =>
      state.muted.includes(from) ? null : seats.map((to) => (from === to ? 0 : state.meeting ? 100 : 50)),
    ),
  }
}
export function connectVoice(connect, host, onView, button, sounds) {
  const client = connect({
    host,
    onView,
    onVoice({ transmitting, receiving }) {
      sounds.volume = transmitting || receiving ? 0.25 : 1
    },
  })
  button.onclick = async () => {
    if (!(await client.openVoice()).ok) button.disabled = true
  }
  return client
}
