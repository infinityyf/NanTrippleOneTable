import type { ZodType } from 'zod'
/** Server side only. Runs in isolation. The platform commits accepted results separately. */
export interface RuleDriver<State, Action, View> {
  min: number
  max: number
  action: ZodType<Action>
  view: ZodType<View>
  /** Decide using only the private view for this seat. Null waits for the next update. */
  bot?(view: View, seat: number): Action | null
  setup(context: { seats: number[]; bots?: number[] }): State
  project(state: State, seat: number | null): View
  /** Mutate only state. Private responses must leave every other view unchanged. */
  reduce(state: State, command: { seat: number; action: Action }):
    | { private?: false; scores?: number[] }
    | { private: true; scores?: never }
}
