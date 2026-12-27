import type { InboxItem } from '../types'
import { CLAUDE, DEFAULT_TYPE } from '../bridge/protocol.mjs'
import type { BridgeMessage } from '../bridge/protocol.mjs'

// Kept per conversation, so a chatty agent never pushes out another one's
// messages; an unread message is kept whatever its age.
export const CONVERSATION_MAX = 200

const ENVELOPE = /<cross-session-message\b([^>]*)>([\s\S]*?)(?:<\/cross-session-message>|$)/
const FROM_NAME = /\bfrom-name="([^"]*)"/
const FROM_ADDRESS = /\bfrom="([^"]*)"/

export type Conversation = { peer: string; items: InboxItem[]; unread: number; last: InboxItem }

export const parseInbound = (text: string, at: number, id: string): InboxItem | null => {
  const envelope = ENVELOPE.exec(text)
  if (!envelope) return null
  const attributes = envelope[1] ?? ''
  const body = (envelope[2] ?? '').trim()
  if (body === '') return null

  return {
    id,
    peer: FROM_NAME.exec(attributes)?.[1] ?? 'another session',
    address: FROM_ADDRESS.exec(attributes)?.[1] ?? null,
    isSent: false,
    type: DEFAULT_TYPE,
    text: body,
    at,
    isUnread: true,
  }
}

export const bridgeItem = (m: BridgeMessage, isSent: boolean, isUnread: boolean): InboxItem => ({
  id: m.id,
  peer: isSent ? m.to : m.from,
  address: null,
  isSent,
  type: m.type,
  text: m.body,
  at: Date.parse(m.timestamp),
  isUnread,
})

export type OwnSession = { names: string[]; sessionId: string | null }

export const isSentBy = (m: BridgeMessage, own: OwnSession): boolean =>
  (m.sessionId !== null && m.sessionId === own.sessionId) || (m.from !== CLAUDE && own.names.includes(m.from))

/**
 * This session's side of the mailbox: what it sent, what was sent to its own
 * name, and what was sent to "claude" and answered by it. A message to
 * "claude" that another session in the folder took is not this one's.
 */
export const ownHistory = (messages: BridgeMessage[], own: OwnSession): InboxItem[] => {
  const sent = messages.filter(m => isSentBy(m, own))
  const answered = new Set(sent.map(m => m.replyTo))
  const received = messages.filter(
    m => !isSentBy(m, own) && ((m.to !== CLAUDE && own.names.includes(m.to)) || answered.has(m.id)),
  )

  return [...sent.map(m => bridgeItem(m, true, false)), ...received.map(m => bridgeItem(m, false, false))]
}

/** Adds the items not in the list yet, by id, oldest first. */
export const addItems = (list: InboxItem[], added: InboxItem[]): InboxItem[] => {
  const byId = new Map(list.map(i => [i.id, i]))
  for (const item of added) if (!byId.has(item.id)) byId.set(item.id, item)
  if (byId.size === list.length) return list
  const counts = new Map<string, number>()

  return [...byId.values()]
    .sort((a, b) => b.at - a.at)
    .filter(i => {
      const count = (counts.get(i.peer) ?? 0) + 1
      counts.set(i.peer, count)

      return count <= CONVERSATION_MAX || i.isUnread
    })
    .reverse()
}

export const markSeen = (list: InboxItem[], isSeen: (item: InboxItem) => boolean): InboxItem[] =>
  list.map(i => (i.isUnread && isSeen(i) ? { ...i, isUnread: false } : i))

export const countUnread = (list: InboxItem[]): number => list.filter(i => i.isUnread).length

/** One entry per agent or session written with, the latest first. */
export const conversations = (list: InboxItem[]): Conversation[] => {
  const byPeer = new Map<string, InboxItem[]>()
  for (const item of list) {
    const items = byPeer.get(item.peer)
    if (items === undefined) byPeer.set(item.peer, [item])
    else items.push(item)
  }

  return [...byPeer]
    .flatMap(([peer, items]) => {
      const last = items.at(-1)

      return last === undefined ? [] : [{ peer, items, unread: countUnread(items), last }]
    })
    .sort((a, b) => b.last.at - a.last.at)
}

/** The end of a list: at least `atLeast` entries, more when unread ones go further back. */
export const fromFirstUnread = <T>(list: T[], isUnread: (entry: T) => boolean, atLeast: number): T[] => {
  const first = list.findIndex(isUnread)
  const start = Math.max(0, list.length - atLeast)

  return list.slice(first === -1 ? start : Math.min(first, start))
}

/** Cut by whole characters, so an emoji is never split. */
export const cutText = (text: string, max: number): string => {
  if (text.length <= max) return text
  const characters = Array.from(text)

  return characters.length <= max ? text : `${characters.slice(0, max).join('').trimEnd()}…`
}

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

export const typedText = (i: InboxItem): string => (i.type === DEFAULT_TYPE ? i.text : `[${i.type}] ${i.text}`)
