export type Player = { bot?: true; id: string; name: string; avatar: number; seat: number | null }
export interface GameView<T> {
  matchId: string
  roomId: string
  gameId: string
  version: string
  window: number
  game: {
    id: string
    version: string
    name: string
    description: string
    driver: string
    theme?: 'cubes' | 'stones' | 'cards'
    genre: string
    sdk: 1
    entry?: string
    bundleId?: string
    resourceFormat?: 1
    bot?: 1
    voice?: 1
    realtime?: 1
    minPlayers: number
    maxPlayers: number
  }
  me: Player
  players: Player[]
  /** Current seated room host. null for an unseated host, absent on older hosts. Never infer from order. */
  hostSeat?: number | null
  status: 'active' | 'finished' | 'aborted'
  canAct: boolean
  data: T
  results: { seat: number; score: number | null }[]
}
export type Receipt = { commandId: string; window: number; finished: boolean }
export type Save = { revision: number; data: unknown; updated: number | null }
/** ROOM_EXPIRED ends this session's room. Stop retrying and let the host return to the lobby. */
export type GameError = Error & { code: string; fields?: string[] }
/** No remote identities, tracks, grant, device or microphone access. */
export type VoiceState = {
  status: 'off' | 'connecting' | 'ready' | 'retry' | 'unavailable'
  canSpeak: boolean
  transmitting: boolean
  receiving: boolean
}
export type LogConfig = { remoteLevel: 'info' | 'warn' }
export type LogEntry = {
  level: 'info' | 'warn' | 'error'
  kind?: 'error' | 'unhandledrejection' | 'sdk' | 'network' | 'render' | 'custom'
  event?: string
  code?: string
  message: string
  stack?: string
  detail?: Record<string, string | number | boolean | null>
}
export interface Client<T, Action> {
  connected: Promise<void>
  /** Opens host controls only. */
  /** Request the host-owned profile. The game cannot send a friend request. */
  openPlayer(seat: number): Promise<{ ok: boolean }>
  /** A normalized PNG for a participant, or null for the numeric fallback. */
  getAvatar(seat: number): Promise<{ png: ArrayBuffer | null }>
  openVoice(): Promise<{ ok: boolean }>
  input(action: Action, commandId?: string): Promise<Receipt>
  act(action: Action, window: number, commandId?: string): Promise<Receipt>
  receipt(commandId: string): Promise<Receipt>
  read(slot: string): Promise<Save>
  list(): Promise<{ slots: { slot: string; revision: number; updated: number }[] }>
  remove(slot: string, revision: number): Promise<{ ok: true }>
  write(slot: string, revision: number, data: unknown): Promise<Save>
  refresh(): Promise<GameView<T>>
  back(): Promise<{ ok: true }>
  /** Best-effort structured log relay to host; resolves {ok:false} if unsupported or throttled. */
  log(entry: LogEntry): Promise<{ ok: boolean }>
  /** Convenience wrapper for error reporting via the host bridge. */
  reportError(payload: Omit<LogEntry, 'level'>): Promise<{ ok: boolean }>
  /** Subscribe to dynamic host remote log level updates (e.g. temporary 'info' tracing). */
  onLogConfig(listener: (config: LogConfig) => void): () => void
  close(): void
}
export function connect<T = unknown, Action = Record<string, unknown>>(options: {
  host: string
  onView: (view: GameView<T>) => void
  onVoice?: (state: VoiceState) => void
  onStatus?: (online: boolean) => void
  onLogConfig?: (config: LogConfig) => void
}): Client<T, Action>
