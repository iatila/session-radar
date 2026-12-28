import type { PluginOptions } from 'claude-code'

import { HISTORY_DAYS, MAX_PUSH_CHAIN } from '../bridge/protocol.mjs'
import { LANGUAGES } from './i18n.ts'

export const PLUGIN = 'session-radar'
const ON = 'on'
const OFF = 'off'
const SWITCH = [ON, OFF] as const

export type SettingGroup = 'waking' | 'notices' | 'history' | 'display'

type Shared = { group: SettingGroup; label: string; help: string }
export type ChoiceSetting = Shared & { kind: 'choice'; default: string; options: readonly string[] }
export type NumberSetting = Shared & {
  kind: 'number'
  default: number
  min: number
  max: number
  /** What the pane offers; a number is picked, never typed. */
  choices: readonly number[]
  unit: string
  zero?: string
}
export type Setting = ChoiceSetting | NumberSetting

const choice = (group: SettingGroup, label: string, help: string, options: readonly string[], value: string): ChoiceSetting =>
  ({ kind: 'choice', group, label, help, options, default: value })

const whole = (
  group: SettingGroup,
  label: string,
  help: string,
  range: Pick<NumberSetting, 'default' | 'min' | 'max' | 'choices' | 'unit' | 'zero'>,
): NumberSetting => ({ kind: 'number', group, label, help, ...range })

export const SETTING_GROUPS: Record<SettingGroup, string> = {
  waking: 'Messages and waking',
  notices: 'Warnings and notices',
  history: 'History',
  display: 'Display',
}

/** Every setting, in the order the pane lists them. plugin.json declares the same fields for /config. */
export const SETTINGS = {
  liveDelivery: choice('waking', 'Wake agents with messages', 'Off: mailbox messages wait until the agent reads them.', SWITCH, ON),
  sleepAfterMinutes: whole('waking', 'Sleep after idle (minutes)', 'A large session idle longer than this is not woken.', {
    default: 60, min: 0, max: 10_080, unit: ' min', zero: 'off', choices: [0, 15, 30, 45, 60, 90, 120, 240, 480, 1_440],
  }),
  sleepContextTokens: whole('waking', 'Large session above (tokens)', 'Only a context above this size is left asleep.', {
    default: 500_000, min: 0, max: 1_000_000, unit: '', zero: 'any size',
    choices: [0, 50_000, 100_000, 200_000, 300_000, 400_000, 500_000, 600_000, 800_000],
  }),
  wakeMaxAgeMinutes: whole('waking', 'Wake for messages up to (minutes)', 'An older mailbox message goes to the Inbox without waking.', {
    default: 30, min: 1, max: 10_080, unit: ' min', choices: [5, 10, 15, 30, 60, 120, 240, 1_440],
  }),
  maxPushChain: whole('waking', 'Replies in a row', 'After this many, the next reply waits in the mailbox.', {
    default: MAX_PUSH_CHAIN, min: 1, max: 100, unit: '', choices: [1, 2, 4, 6, 8, 12, 20, 30, 50],
  }),
  agentWarnings: choice('notices', 'Warn agents about edit conflicts', 'Refuse the first edit of a file another working session just changed.', SWITCH, ON),
  readWarnings: choice('notices', 'Warn when a file already read changes', 'With its next edit, a session is told once which files it read have changed. Nothing is refused.', SWITCH, ON),
  folderWarnings: choice('notices', 'Warn when sessions share a folder', 'A note when several sessions work in one folder at once.', SWITCH, ON),
  editWindowMinutes: whole('notices', 'Conflict window (minutes)', 'How long an edit counts as recent.', {
    default: 30, min: 1, max: 1_440, unit: ' min', choices: [5, 10, 15, 30, 60, 120, 240],
  }),
  finishedNotices: choice('notices', 'Finished notices', 'Which sessions tell you they finished or need you.', ['this-project', 'all-projects'], 'this-project'),
  notifications: choice('notices', 'Notifications', 'The default for /radar notify.', SWITCH, ON),
  historyDays: whole('history', 'Keep history (days)', 'Older read messages are deleted. Unread messages stay.', {
    default: HISTORY_DAYS, min: 7, max: 365, unit: ' days', choices: [7, 14, 30, 90, 365],
  }),
  language: choice('display', 'Language', 'Automatic follows the VS Code display language.', ['auto', ...LANGUAGES], 'auto'),
  statusLine: choice('display', 'Status line', 'The default for /radar status.', SWITCH, ON),
  warnPercent: whole('display', 'Amber from (%)', 'Context and rate limits turn amber here.', {
    default: 60, min: 1, max: 100, unit: '%', choices: [40, 50, 60, 70, 80, 90],
  }),
  alertPercent: whole('display', 'Red from (%)', 'Context and rate limits turn red here.', {
    default: 85, min: 1, max: 100, unit: '%', choices: [70, 75, 80, 85, 90, 95],
  }),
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

const THOUSAND = 1_000
const MILLION = 1_000_000

const short = (value: number): string => {
  if (value >= MILLION && value % MILLION === 0) return `${value / MILLION}M`

  return value >= THOUSAND && value % THOUSAND === 0 ? `${value / THOUSAND}k` : String(value)
}

export const numberLabel = (setting: NumberSetting, value: number, say = (text: string): string => text): string =>
  value === 0 && setting.zero !== undefined ? say(setting.zero) : `${short(value)}${say(setting.unit)}`

/** The listed values, with any other in use (set through /config) added in order. */
export const numberChoices = (setting: NumberSetting, ...inUse: number[]): number[] =>
  [...new Set([...setting.choices, ...inUse])].sort((a, b) => a - b)
