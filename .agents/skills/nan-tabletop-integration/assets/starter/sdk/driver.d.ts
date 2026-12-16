import type { ZodType } from 'zod'
import type { RuleLogger } from './log.js'
/** Sorted seats on both axes. Null denies publication, 0 blocks delivery. Never project. */
export type VoicePolicy = { channel: string; rows: (number[] | null)[] }
/** Supplied by the server on each operation. null if the room host is not a participant. */
export type HostContext = { hostSeat?: number | null; log?: RuleLogger }
/** Server side only. Runs in isolation. The platform commits accepted results separately. */
export interface RuleDriver<State, Action, View> {
  voice?(state: State, seats: number[]): VoicePolicy
  min: number
  max: number
  action: ZodType<Action>
  view: ZodType<View>
  /** Decide using only the private view for this seat. Null waits for the next update. */
  bot?(view: View, seat: number, context?: { log?: RuleLogger }): Action | null
  /** realtime:1. Validate each command independently. All times are server milliseconds. */
  frame?(
    state: State,
    batch: HostContext & { now: number; inputs: { seat: number; received: number; action: unknown }[] },
  ): { scores?: number[] }
  setup(context: HostContext & { seats: number[]; bots?: number[] }): State
  project(state: State, seat: number | null): View
  /** Mutate only state. Private responses must leave every other view unchanged. */
  reduce(
    state: State,
    command: HostContext & { seat: number; action: Action },
  ): { private?: false; running?: true; scores?: number[] } | { private: true; scores?: never }
}
