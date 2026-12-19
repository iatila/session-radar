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

export const CLAUDE: 'claude'
export const CODEX: 'codex'
export const BRIDGE_DIR: string
export const MESSAGES_DIR: string
export const MESSAGE_SUFFIX: string
export const TMP_SUFFIX: string
export const TYPES: MessageType[]
export const DEFAULT_TYPE: 'message'
export const STATUSES: MessageStatus[]
export const MAX_BODY_CHARS: number
export const NAME_PATTERN: RegExp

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
