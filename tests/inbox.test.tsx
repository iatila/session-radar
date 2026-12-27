import { expect, test } from 'claude-code/testing'

import { createMessage } from '../bridge/protocol.mjs'
import {
  CONVERSATION_MAX,
  addItems,
  conversations,
  countUnread,
  cutText,
  fromFirstUnread,
  markSeen,
  ownHistory,
  parseInbound,
} from '../hooks/inbox'
import type { InboxItem } from '../types'

const SELF_ID = '11111111-1111-4111-8111-111111111111'

const item = (id: string, over: Partial<InboxItem> = {}): InboxItem => ({
  id,
  peer: 'codex',
  address: null,
  isSent: false,
  type: 'message',
  text: `text ${id}`,
  at: 0,
  isUnread: false,
  ...over,
})

test('a peer message envelope yields its sender, address and body', () => {
  const read = (text: string) => parseInbound(text, 5, 'm1')

  expect(
    read('<cross-session-message from="uds:x" from-name="webshop-6d">\nCart is done.\n</cross-session-message>'),
  ).toEqual(item('m1', { peer: 'webshop-6d', address: 'uds:x', text: 'Cart is done.', at: 5, isUnread: true }))
  expect(read('plain prompt')).toBe(null)
  expect(read('<cross-session-message from="uds:x"></cross-session-message>')).toBe(null)
})

test('messages group into one conversation per agent, both directions, the latest first', () => {
  const list = addItems([], [
    item('b', { at: 2, isSent: true }),
    item('a', { at: 1, isUnread: true }),
    item('c', { at: 3, peer: 'webshop-6d', isUnread: true }),
    item('d', { at: 4, isUnread: true }),
  ])

  expect(conversations(list).map(c => [c.peer, c.items.map(i => i.id).join(''), c.unread])).toEqual([
    ['codex', 'abd', 2],
    ['webshop-6d', 'c', 1],
  ])
  expect(addItems(list, [item('a')])).toBe(list)
  expect(countUnread(markSeen(list, i => i.peer === 'codex'))).toBe(1)
})

test('a chatty agent pushes out neither another conversation nor an unread message', () => {
  const chatty = Array.from({ length: CONVERSATION_MAX + 50 }, (_, i) => item(`x${i}`, { at: 100 + i }))
  const list = addItems([], [
    item('old-unread', { at: 1, isUnread: true }),
    item('old-read', { at: 2 }),
    item('other', { at: 3, peer: 'webshop-6d' }),
    ...chatty,
  ])
  const ids = new Set(list.map(i => i.id))

  expect(ids.has('old-unread')).toBe(true)
  expect(ids.has('other')).toBe(true)
  expect(ids.has('old-read')).toBe(false)
  expect(list).toHaveLength(CONVERSATION_MAX + 2)
})

test('the first look reaches back to the first unread message', () => {
  const list = [1, 2, 3, 4, 5, 6]

  expect(fromFirstUnread(list, () => false, 2)).toEqual([5, 6])
  expect(fromFirstUnread(list, n => n === 2, 2)).toEqual([2, 3, 4, 5, 6])
  expect(fromFirstUnread(list, n => n === 6, 2)).toEqual([5, 6])
  expect(fromFirstUnread(list, () => false, 9)).toEqual(list)
})

test('long text is cut by whole characters', () => {
  expect(cutText('kısa', 10)).toBe('kısa')
  expect(cutText('👍👍👍', 2)).toBe('👍👍…')
  expect(cutText('İğüşöç', 3)).toBe('İğü…')
})

test('history holds what this session sent, was sent, or answered, not what another session took', () => {
  const make = (ms: number, over: { from: string; to: string; sessionId?: string; replyTo?: string }) =>
    createMessage({ project: 'c:/work/webshop', body: `m${ms}`, ...over }, ms, `${ms}abcdefgh`)
  const answered = make(1, { from: 'codex', to: 'claude' })
  const takenByOther = make(2, { from: 'codex', to: 'claude' })
  const messages = [
    answered,
    takenByOther,
    make(3, { from: 'webshop-04', to: 'codex', replyTo: answered.id }),
    make(4, { from: 'webshop-6d', to: 'codex', replyTo: takenByOther.id }),
    make(5, { from: 'codex', to: 'webshop-04' }),
    make(6, { from: 'claude', to: 'antigravity', sessionId: SELF_ID }),
    make(7, { from: 'claude', to: 'antigravity', sessionId: 'another' }),
  ]
  const own = ownHistory(messages, { names: ['claude', 'webshop-04'], sessionId: SELF_ID })

  expect(own.map(i => [i.text, i.peer, i.isSent]).sort()).toEqual([
    ['m1', 'codex', false],
    ['m3', 'codex', true],
    ['m5', 'codex', false],
    ['m6', 'antigravity', true],
  ])
  expect(own.some(i => i.isUnread)).toBe(false)
})
