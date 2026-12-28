export type MessageType = 'message' | 'task' | 'reply' | 'review' | 'done' | 'error'
export type MessageStatus = 'sent' | 'delivered' | 'read'

export type BridgeMessage = {
  id: string
  from: string
  to: string
  project: string | null
  sessionId: string | null
  timestamp: string
  type: MessageType
  body: string
  status: MessageStatus
  replyTo: string | null
}

export type MessageInput = {
  from: string
  to: string
  project: string | null
  sessionId?: string | null
  type?: string
  body: string
  replyTo?: string | null
}

export type Reader = { names: string[]; project: string | null }

export type LiveAgent = 'codex' | 'antigravity'

export type Self = { agent: LiveAgent; thread: string; reach: Record<string, string> }

export type Presence = Self & { project: string; seenAt: string }

export const CLAUDE: 'claude'
export const CODEX: 'codex'
export const ANTIGRAVITY: 'antigravity'
export const LIVE_AGENTS: LiveAgent[]
export const BRIDGE_DIR: string
export const MESSAGES_DIR: string
export const AGENTS_DIR: string
export const MESSAGE_SUFFIX: string
export const TMP_SUFFIX: string
export const TYPES: MessageType[]
export const DEFAULT_TYPE: 'message'
export const STATUSES: MessageStatus[]
export const MAX_BODY_CHARS: number
export const NAME_PATTERN: RegExp
export const THREAD_PATTERN: RegExp
export const ID_PATTERN: RegExp
export const BRIDGE_SETTINGS: string
export const pushChainLimit: (text: string | null) => number
export const HISTORY_DAYS: number
export const historyDays: (text: string | null) => number
export const MAX_PUSH_CHAIN: number
export const AGENT_MESSAGE_RULE: string

export function senderName(name: string): string | null
export function normalizeProject(path: string): string
export function sameProject(a: string, b: string): boolean
export function newId(ms: number, random: string): string
export function messageFile(id: string): string
export function tmpFile(id: string, random: string): string
export function createMessage(input: MessageInput, ms: number, random: string): BridgeMessage
export function parseMessage(text: string): BridgeMessage | null
export function encodeMessage(message: BridgeMessage): string
export function isFor(message: Pick<BridgeMessage, 'to' | 'project'>, reader: Reader): boolean
export function advance(message: BridgeMessage, status: MessageStatus): BridgeMessage
export function detectAgent(env: Record<string, string | undefined>, names: string[]): Self | null
export function presenceFile(agent: string, thread: string): string
export function createPresence(self: Self, project: string, ms: number): Presence
export function parsePresence(text: string): Presence | null
export function pickPresence(records: Presence[], agent: string, project: string | null): Presence | null
export function wakeArgv(agent: string, exe: string[], thread: string, text: string): string[]
export function replyCommand(cli: string, message: Pick<BridgeMessage, 'from' | 'id'>, as: string | null): string
export function wakeText(message: BridgeMessage, reply: string): string
export function chainDepth(
  message: Pick<BridgeMessage, 'replyTo'>,
  load: (id: string) => Promise<Pick<BridgeMessage, 'replyTo'> | null> | Pick<BridgeMessage, 'replyTo'> | null,
  max?: number,
): Promise<number>
