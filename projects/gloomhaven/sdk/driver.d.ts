import type { ZodType } from 'zod'
/** Server side only. Runs in isolation. The platform commits accepted results separately. */
export interface RuleDriver<State, Action, View> {
  min: number
  max: number
  action: ZodType<Action>
  view: ZodType<View>
  setup(context: { seats: number[]; hostSeat?: number | null }): State
  project(state: State, seat: number | null): View
  /** Mutate only state. Private responses must leave every other view unchanged. */
  reduce(state: State, command: { seat: number; hostSeat?: number | null; action: Action }):
    | { private?: false; scores?: number[] }
    | { private: true; scores?: never }
}
