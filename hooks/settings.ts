import type { PluginOptions } from 'claude-code'

import { MAX_PUSH_CHAIN } from '../bridge/protocol.mjs'

export const PLUGIN = 'session-radar'
const ON = 'on'
const OFF = 'off'
const SWITCH = [ON, OFF] as const

export type SettingGroup = 'waking' | 'notices' | 'display'

type Shared = { group: SettingGroup; label: string; help: string }
export type ChoiceSetting = Shared & { kind: 'choice'; default: string; options: readonly string[] }
export type NumberSetting = Shared & { kind: 'number'; default: number; min: number; max: number }
export type Setting = ChoiceSetting | NumberSetting

const choice = (group: SettingGroup, label: string, help: string, options: readonly string[], value: string): ChoiceSetting =>
  ({ kind: 'choice', group, label, help, options, default: value })

const whole = (group: SettingGroup, label: string, help: string, value: number, min: number, max: number): NumberSetting =>
  ({ kind: 'number', group, label, help, default: value, min, max })

export const SETTING_GROUPS: Record<SettingGroup, string> = {
  waking: 'Messages and waking',
  notices: 'Warnings and notices',
  display: 'Display',
}

/** Every setting, in the order the pane lists them. plugin.json declares the same fields for /config. */
export const SETTINGS = {
  liveDelivery: choice('waking', 'Wake agents with messages', 'Off: mailbox messages wait until the agent reads them.', SWITCH, ON),
  sleepAfterMinutes: whole('waking', 'Sleep after idle (minutes)', 'A large session idle longer than this is not woken. 0 turns this off.', 60, 0, 10_080),
  sleepContextTokens: whole('waking', 'Large session above (tokens)', 'Only a context above this size is left asleep. 0 counts any size.', 500_000, 0, 10_000_000),
  wakeMaxAgeMinutes: whole('waking', 'Wake for messages up to (minutes)', 'An older mailbox message goes to the Inbox without waking.', 30, 1, 10_080),
  maxPushChain: whole('waking', 'Replies in a row', 'After this many, the next reply waits in the mailbox.', MAX_PUSH_CHAIN, 1, 100),
  agentWarnings: choice('notices', 'Warn agents about edit conflicts', 'Refuse the first edit of a file another working session just changed.', SWITCH, ON),
  editWindowMinutes: whole('notices', 'Conflict window (minutes)', 'How long an edit counts as recent.', 30, 1, 1_440),
  finishedNotices: choice('notices', 'Finished notices', 'Which sessions tell you they finished or need you.', ['this-project', 'all-projects'], 'this-project'),
  notifications: choice('notices', 'Notifications', 'The default for /radar notify.', SWITCH, ON),
  statusLine: choice('display', 'Status line', 'The default for /radar status.', SWITCH, ON),
  warnPercent: whole('display', 'Amber from (%)', 'Context and rate limits turn amber here.', 60, 1, 100),
  alertPercent: whole('display', 'Red from (%)', 'Context and rate limits turn red here.', 85, 1, 100),
} satisfies Record<string, Setting>

export type SettingKey = keyof typeof SETTINGS
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[]

export type Settings = {
  [K in SettingKey]: (typeof SETTINGS)[K] extends NumberSetting ? number : string
}

export const readSettings = (options: PluginOptions): Settings =>
  Object.fromEntries(SETTING_KEYS.map(key => [key, options[key] ?? SETTINGS[key].default])) as Settings

export const isOn = (value: string): boolean => value !== OFF

export type Overrides = Partial<Settings>

const isValid = (setting: Setting, value: unknown): boolean =>
  setting.kind === 'choice'
    ? typeof value === 'string' && setting.options.includes(value)
    : Number.isInteger(value) && (value as number) >= setting.min && (value as number) <= setting.max

/** What the pane saved, as read back: an older version may have left anything there. */
export const readOverrides = (stored: unknown): Overrides => {
  const saved = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>

  return Object.fromEntries(
    SETTING_KEYS.filter(key => isValid(SETTINGS[key], saved[key])).map(key => [key, saved[key]]),
  ) as Overrides
}

const COUNT_SUFFIX: Record<string, number> = { '': 1, k: 1_000, m: 1_000_000 }

/** A typed number such as `500000`, `500_000` or `500k`, inside the setting's range; else null. */
export const parseCount = (text: string, setting: NumberSetting): number | null => {
  const typed = /^(\d+)([km]?)$/i.exec(text.replace(/[\s_,]/g, ''))
  if (typed === null) return null
  const value = Number(typed[1]) * (COUNT_SUFFIX[(typed[2] ?? '').toLowerCase()] ?? 1)

  return value >= setting.min && value <= setting.max ? value : null
}
