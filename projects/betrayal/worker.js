// The host may wake every bot on a public action. An idle bot needs no catalogue,
// role books, map generation or validation of the rest of its host-generated view.
const input = globalThis.nanInput
if (input.op === 'bot' && Array.isArray(input.view?.actions) && input.view.actions.length === 0) {
  process.stdout.write('{"action":null}')
} else {
  const { default: game } = await import('./rules.js')
  const { run } = await import('./runtime.js')
  process.stdout.write(JSON.stringify(run(game, input)))
}
