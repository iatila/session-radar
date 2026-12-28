export type Identity = {
  name: string | null
  ref: string | null
  title: string | null
  sessionId: string | null
  error: string | null
}

export type Peer = {
  name: string
  ref: string | null
  kind: string | null
  status: string | null
  startedAt: number | null
  started: string | null
  cwd: string | null
  project: string
  sessionId: string | null
  title: string | null
  isSelf: boolean
}

export type Directory = { peers: Peer[]; refreshedAt: number | null }

export type RateLimit = { kind: string; percentUsed: number; resetsAt: string | null }

export type Usage = {
  startedAt: number | null
  contextTokens: number | null
  contextWindow: number | null
  contextPercent: number | null
  costUsd: number | null
  rateLimits: RateLimit[]
}

export type Tokens = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type TurnPoint = { ms: number; contextPercent: number | null; costUsd: number | null }

export type Turns = {
  history: TurnPoint[]
  count: number
  totalMs: number
  lastMs: number
  aborted: number
  main: Tokens
  agents: Tokens
  agentTurns: number
}

export type ToolStat = { calls: number; errors: number; denied: number }

export type Tools = Record<string, ToolStat>

export type View = 'all' | 'sessions' | 'usage' | 'tools' | 'settings'

/** Whether the main conversation runs a turn, and when its last one started or ended. */
export type Activity = { isBusy: boolean; at: number | null }

/** One message of a conversation: received from `peer`, or sent to it. */
export type InboxItem = {
  id: string
  peer: string
  /** The address a Claude session's message came from, which a reply may name instead of `peer`. */
  address: string | null
  isSent: boolean
  type: string
  text: string
  at: number
  isUnread: boolean
}

/** The conversation open in the Inbox card, how many of its messages show, and which long ones show whole. */
export type OpenConversation = { peer: string | null; shown: number; expanded: string[] }

export type AgentTab = 'claude' | 'codex' | 'antigravity'

/** A Codex or Antigravity conversation that ran the bridge CLI, without its reach variables. */
export type AgentSeen = { agent: 'codex' | 'antigravity'; thread: string; project: string; seenAt: number }

/** `read`: files this session read and another one changed since; `target` lists them. */
export type Conflict = {
  kind: 'folder' | 'file' | 'read'
  project: string
  target: string
  sessions: string[]
}

export type MonthRange = 'thisMonth' | 'lastMonth' | 'threeMonths'

/** `from` is set when the records begin after the range does. */
export type MonthSpend = { range: MonthRange; usd: number; from: string | null }

export type Spend = {
  todayUsd: number
  weekUsd: number
  byProject: { project: string; usd: number }[]
  sessions: number
  months: MonthSpend[]
  updatedAt: number | null
}

export type LedgerEdit = { file: string; at: number }

export type Waiting = { kind: string; message: string; at: number }

export type WaitingSession = {
  sessionId: string
  name: string
  title: string | null
  project: string
  cwd: string
  kind: string
  message: string
  at: number
}

export type PeerEdit = { name: string; sessionId: string; at: number }

/**
 * A file read at `readAt` that changed at `at`, after it; `by` is the session that did it, when known.
 * `at` is null when the file is no longer there: nothing says when it went.
 */
export type StaleRead = { file: string; at: number | null; readAt: number; by: (PeerEdit & { project: string }) | null }

/** When a file was read, and its modification time then; null when only the ledger can tell. */
export type ReadMark = { at: number; mtimeMs: number | null }

/** A command of this session: a file that changed while it ran counts as changed by it. */
export type OwnRun = { from: number; to: number }

export type LedgerFile = {
  sessionId: string
  name: string | null
  title: string | null
  cwd: string
  project: string
  day: string
  usd: number
  edits: LedgerEdit[]
  waiting: Waiting | null
  updatedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'session-radar': {
      identity: Shaped<Identity>
      directory: Shaped<Directory>
      usage: Shaped<Usage>
      turns: Shaped<Turns>
      tools: Shaped<Tools>
      isStatusOn: boolean | null
      isOfflineShown: boolean
      isNotifyOn: boolean | null
      view: View
      inbox: Shaped<InboxItem[]>
      conversation: Shaped<OpenConversation>
      isInboxAllShown: boolean
      conflicts: Shaped<Conflict[]>
      waiting: Shaped<WaitingSession[]>
      spend: Shaped<Spend>
      compose: string | null
      agents: Shaped<AgentSeen[]>
      agentTab: AgentTab
      ledgerError: string | null
      activity: Shaped<Activity>
      settingsRevision: number
    }
  }
}
