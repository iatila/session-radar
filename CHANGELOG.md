# Changelog

All notable changes to session-radar are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Until 1.0.0, minor versions may change existing behavior; anything that affects
an existing setup is listed under **Changed**.

## [0.8.0] - 2026-12-29

### Added

- **Out-of-date reads.** When a file this session has read is changed, moved or
  deleted by another session, Codex, Antigravity or you, the next edit here carries a note naming
  that file, once, so the agent can check whether its work is affected. The edit
  is not refused. If the session has stopped and another Claude session made the
  change, a card and a notification say so. **Warn when a file already read
  changes** turns it off.

### Fixed

- The warning an agent gets about an edit conflict gave the time in the display
  language; text that agents read is now all English.

## [0.7.0] - 2026-12-28

### Added

- **Sleeping sessions stay asleep.** A session idle for over an hour with more
  than 500,000 tokens in context is no longer woken by a message from another
  Claude session, Codex or Antigravity, so its whole context is not read again
  for it. You are still notified. A mailbox message waits in the mailbox; a
  Claude session's message is read on the next turn you start. Both limits are
  settings, and 0 minutes turns the rule off.
- **14 languages.** The pane, status line, toasts, notifications and command
  replies follow the VS Code display language, or the **Language** setting:
  one for each VS Code language pack. The translations are machine-made. Text
  that agents read stays English.
- **Monthly spend.** The Spend card adds this month, last month and the last 3
  months. A range the records do not fully cover says from which day it counts,
  and the figures are marked as estimates.
- **Settings tab** in the pane (key `5`): every setting with its default, a mark
  on changed values and reset buttons. A value saved there holds for every
  session and goes over the one in `/config`.
- New settings for what was fixed in code before: how old a message may be and
  still wake, replies in a row, the conflict window, the amber and red levels,
  and whether notifications and the status line start on.

- **Keep history (days)**, 7 by default: older read messages and agent records
  are deleted. Unread messages are kept. Daily spend records are kept for 13
  months, so the monthly totals keep their history.
- **Warn when sessions share a folder** can be turned off.

### Fixed

- After `/clear` or `/resume` in the same window, the new conversation was not
  followed: its cost was not recorded until a restart.
- Files written by a shell command were invisible to conflict warnings.
- Edits from before midnight were ignored just after it.
- Daily spend records were never deleted; they now go after 13 months.
- A shared folder was reported as a possible conflict; it is now a **Same
  folder** note and is not counted in the status line.

### Changed

- Read messages are kept for 7 days, not 30.
- By default, a large session that has been idle for over an hour is no longer
  woken. Set **Sleep after idle (minutes)** to 0 for the old behavior.
- Redrawn README images.

## [0.6.1] - 2026-12-27

### Changed

- Buttons in the VS Code pane now have a clear visual hierarchy. The active tab,
  unread conversations and **Reply** are filled; everything else is outlined.

### Fixed

- Sessions named after their tab title showed the same name twice.
- `/radar rename` was missing from the command's built-in help.

## [0.6.0] - 2026-12-27

### Added

- **Threaded inbox.** Messages are grouped into one conversation per Claude
  session, Codex or Antigravity, showing both sides. Long messages expand in
  full, earlier messages load on demand, and you can reply inline.
- Conversation history with Codex and Antigravity is restored when a session is
  reopened.
- Claude sessions are listed in the inbox by tab title, matching the Sessions
  card.

### Changed

- Message retention is now 200 per conversation, up from 20 in total. Unread
  messages are never dropped.
- `/radar codex status` and `/radar antigravity status` are scoped to the
  current project.
- Messages from other Claude sessions now trigger a notification, as documented.
  Use `/radar notify off` to opt out.

### Fixed

- Messages delivered late were not flagged as unread if a newer message had
  already been read.
- Reading one agent's messages cleared the unread state of all other
  conversations.
- `/radar inbox` and `/radar codex inbox` marked every message as read while
  printing only the last five.
- Replies addressed to a session's previous name were lost after
  `/radar rename`.
- A session could be woken by its own message to `claude`.

## [0.5.1] - 2026-12-21

### Changed

- Agents now receive the same safety instructions everywhere: they may read
  files and reply, but must ask you before changing files, running commands with
  side effects, or sending data outside the mailbox. Run `/radar setup` again to
  update the instructions for Codex and Antigravity.

### Fixed

- Sessions with spaces or symbols in their name could not exchange messages with
  Codex or Antigravity.
- `/radar setup` rewrote the mailbox path in Codex's `config.toml` with different
  slashes, depending on where it was run from.

## [0.5.0] - 2026-12-21

### Added

- **Google Antigravity support**, alongside Claude Code and Codex.
- **Live delivery.** A message now wakes the agent it is addressed to instead of
  waiting for its next inbox check. Controlled by the new *Wake agents with
  messages* setting, on by default.
- Claude, Codex and Antigravity tabs in the Sessions card.
- `/radar setup` configures Codex and Antigravity in one step;
  `/radar setup remove` reverts it.

### Changed

- `/radar send codex` now wakes Codex. Turn off *Wake agents with messages* to
  keep the previous behavior.
- Renamed the `codex` skill to `bridge`, and `CODEX_BRIDGE.md` to `BRIDGE.md`.
- The bridge CLI's `--as` option now defaults to the agent running the command
  instead of always `codex`.

## [0.4.0] - 2026-12-20

### Added

- **Codex bridge.** A local mailbox for exchanging messages between Claude Code
  and OpenAI Codex, with `/radar send codex`, `/radar codex inbox` and
  `/radar codex status`.
- `/radar rename` gives the current session a unique `<folder>-<number>` name.

## [0.3.0] - 2026-11-13

### Added

- **Edit protection.** An agent's first edit to a file that another active
  session has just changed is blocked once, so it can re-read the file before
  trying again. Controlled by the new *Warn agents about edit conflicts* setting.
- A card, status line indicator and notification when another session is waiting
  for your input.

## [0.2.0] - 2026-11-07

### Added

- *Finished notices* setting: get notified about sessions in the current project
  only, or across all projects.

## [0.1.1] - 2026-11-07

### Changed

- Finished notices are limited to sessions in the same project folder.

### Fixed

- Copying a session name did not work in VS Code, the desktop app or the mobile
  app.

## [0.1.0] - 2026-11-07

Initial release.

### Added

- Side pane listing every open Claude Code session by project, with its tab
  title, peer name and status.
- Messaging between sessions from the pane or with `/radar send`.
- Warnings when two sessions work in the same folder or edit the same file.
- Notifications when a session finishes.
- Usage overview: context, rate limits, cost, tokens and tool calls for the
  current session, plus spend across all sessions.
- Status line summary.

[0.8.0]: https://github.com/iatila/session-radar/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/iatila/session-radar/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/iatila/session-radar/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/iatila/session-radar/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/iatila/session-radar/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/iatila/session-radar/compare/0ff820a...v0.5.0
[0.4.0]: https://github.com/iatila/session-radar/compare/5315633...0ff820a
[0.3.0]: https://github.com/iatila/session-radar/compare/453758b...5315633
[0.2.0]: https://github.com/iatila/session-radar/compare/0875c1e...453758b
[0.1.1]: https://github.com/iatila/session-radar/compare/f29a125...0875c1e
[0.1.0]: https://github.com/iatila/session-radar/tree/f29a125
