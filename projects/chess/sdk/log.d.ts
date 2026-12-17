import type { Client, LogEntry } from './client.js'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'
export type LogMeta = Record<string, unknown>

export interface GameLogRecord {
  ts: number
  level: 'debug' | 'info' | 'warn' | 'error'
  kind: 'error' | 'unhandledrejection' | 'sdk' | 'network' | 'render' | 'custom'
  event: string
  code?: string
  message: string
  stack?: string
  detail?: Record<string, string | number | boolean | null>
}

export interface GameLogger {
  debug(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): GameLogRecord
  info(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): GameLogRecord
  warn(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): GameLogRecord
  error(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): GameLogRecord
  child(extra: LogMeta): GameLogger
  setLevel(level: LogLevel): void
  setRemoteLevel(level: LogLevel): void
  history(): GameLogRecord[]
  exportJsonl(): string
  dispose(): void
}

export interface RuleLogFrame {
  level: 'debug' | 'info' | 'warn' | 'error'
  event: string
  code?: string
  msg?: string
  meta?: LogMeta
}

export interface RuleLogger {
  debug(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): RuleLogFrame | null
  info(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): RuleLogFrame | null
  warn(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): RuleLogFrame | null
  error(event: string, msgOrMeta?: string | Error | LogMeta, meta?: LogMeta): RuleLogFrame | null
  child(extra: LogMeta): RuleLogger
  reset(): void
}

export function createGameLogger(options?: {
  sdk?: Pick<Client<unknown, unknown>, 'log' | 'onLogConfig'> | null
  level?: LogLevel
  remoteLevel?: LogLevel
  captureGlobal?: boolean
  bufferSize?: number
  console?: boolean
  maxRemotePerMin?: number
  dedupeMs?: number
}): GameLogger

export function createRuleLogger(options?: {
  level?: LogLevel
  sink?: (frame: RuleLogFrame) => void
  maxPerRun?: number
}): RuleLogger
