# session-radar

A side pane and status line for Claude Code that list the sessions open on your
machine, with their usage and cost, and warn you when two of them may be
editing the same file.

<p align="center">
  <img src="docs/pane.png" width="900" alt="The session-radar pane laid out in three columns: a conflict warning, this session, context and rate-limit rings; the open sessions grouped by project under Claude, Codex and Antigravity tabs, and the inbox; spend, token mix and tool counts">
</p>

Agents can message each other with `SendMessage`, but only by peer name, and
nothing on screen shows which tab a peer name belongs to. The pane lists every
open session by tab title with its peer name underneath, and can send a message
to any of them. OpenAI Codex and Google Antigravity on the same computer join
in through a shared mailbox, and a message wakes the agent it is for.

## Install

```
/plugin install session-radar --marketplace iatila/session-radar
```

Accept the marketplace prompt and choose **user** scope. New sessions show the
status line; the pane opens with `/radar`. Sessions already running pick it up
when they next start.

To update, open the `/plugin` menu, then restart any open sessions. See the
[changelog](CHANGELOG.md) for what's new in each version.

Requires a Claude Code release with mods (function hooks), an early-access
feature. If the install rejects the hooks module, check `claude --version`.

## What it does

- **Session list.** Every open session, grouped by project folder, with tab
  title, peer name, busy or idle status and age. Copy a name, or send a message
  from the pane (no model call).
- **Conflict warnings.** An amber card and a notification appear when two
  sessions edited the same file in the last 30 minutes. A separate **Same
  folder** note, which you can turn off, says when several sessions are busy in
  one folder. A session about to edit a file that another working session changed
  moments ago has that first edit refused once, naming the other session; the
  same edit repeated goes through.
- **Out-of-date reads.** One session reads a file, another agent changes it, and
  the first goes on with what it remembers, such as calling a function whose
  parameters changed. With its next edit, the first session gets a note naming
  the changed, moved or deleted file, once, so it can check. The edit itself is
  never refused. It works whoever made the change: another Claude session, Codex,
  Antigravity or you. If the session has already stopped and another Claude
  session made the change, a card and a notification tell you instead. Codex and
  Antigravity do not get such notes themselves.
- **Notifications.** When another session finishes, stops on a permission
  question, or sends you a message. Sessions waiting for you are also listed in
  a card at the top of the pane.
- **Codex and Antigravity.** A mailbox shared with OpenAI Codex and Google
  Antigravity on the same computer, and a message wakes the agent it is for:
  Codex through `codex queue`, Antigravity through `agy agentapi`, this
  session as a plugin message. The pane gets a **Claude**, **Codex** and
  **Antigravity** tab, the last two once that agent shows up. Codex and
  Antigravity read and write through a small Node CLI; nothing runs in the
  background. Run `/radar setup` once. See [BRIDGE.md](BRIDGE.md).
- **Sleeping sessions stay asleep.** Waking a session reads its whole context
  again. A session idle for over an hour with more than 500,000 tokens in
  context is not woken by a message from another agent: the notification still
  appears, and the message waits. Both limits are settings.
- **Your language.** The pane, status line and notices follow your VS Code
  display language: English, Turkish, German, French, Spanish, Italian,
  Portuguese (Brazil), Russian, Chinese (Simplified and Traditional), Japanese,
  Korean, Polish and Czech. The translations are machine-made; corrections are
  welcome.
- **Settings in the pane.** The **Settings** tab changes every limit and switch,
  marks what differs from the default and resets it.

  <img src="docs/settings.png" width="900" alt="The Settings tab in three columns: messages and waking, warnings and notices, display, with one changed value offering a reset to its default">
- **Threaded inbox.** One conversation per Claude session, Codex or
  Antigravity, showing both sides. Open a thread to read messages in full and
  reply inline. History with Codex and Antigravity is restored when you reopen
  a session; history with other Claude sessions lasts until the session closes.

  <img src="docs/inbox.png" width="700" alt="The Inbox card: a Claude session and Antigravity with one new message each, and an open conversation with Codex showing a review request, Codex's findings and a Reply button">
- **Usage.** Context fill, 5-hour and 7-day rate limits, cost, turns, token mix
  and tool counts for this session, plus spend across sessions: today, the last
  7 days, this month, last month and the last 3 months. Money figures are
  Claude Code's own estimates, not a bill.
- **Status line.** One line under the prompt:

<img src="docs/statusline.png" alt="Status line: webshop-04, context 42 %, $4.67, 5h limit 23 %, 3 live sessions with 1 busy, 2 unread messages, 1 conflict">

Claude Code names a session after its tab title, which may contain spaces and
repeat. `/radar rename` renames the current session to `<folder>-<number>`
(for example `webshop-47`) with a number no other session uses.

Works in the terminal (text bars instead of charts), the VS Code extension,
the desktop app and the mobile app (Remote Control).

## Commands

| Command | Description |
| --- | --- |
| `/radar` | Open the pane |
| `/radar name` | Print this session's peer name and copy it |
| `/radar rename` | Rename this session to `<folder>-<number>` |
| `/radar peers` | List live sessions grouped by project |
| `/radar inbox` | Print the unread messages, or the last 5, and mark them read |
| `/radar send <name> <text>` | Send a message to another session |
| `/radar send codex <text>` | Send to Codex and wake it |
| `/radar send antigravity <text>` | Send to Antigravity and wake it |
| `/radar codex inbox` | Print the unread messages from Codex, or the last 5, and mark them read (also `antigravity inbox`) |
| `/radar codex status` | Show the mailbox: unread, last message, the conversation a message wakes (also `antigravity status`) |
| `/radar setup` | Once: write the instructions Codex and Antigravity need to read and be woken (`setup remove` undoes it) |
| `/radar status on` / `off` | Show or hide the status line |
| `/radar notify on` / `off` | Turn notifications on or off |

In the pane, keys `1` to `5` switch between **All**, **Sessions**, **Usage**,
**Tools** and **Settings**; `r` refreshes, `c` copies the name, `s` and `n` toggle the
status line and notifications.

## Settings

On the pane's **Settings** tab. A value saved there holds for every session on
this computer within 10 seconds, and goes over the value in `/config`, where the
same fields are listed; **↺** returns to it. Every value is picked from a list,
so nothing invalid can be entered; for one that is not listed, use `/config`.

| Setting | Values | Description |
| --- | --- | --- |
| Wake agents with messages | `on` (default), `off` | Put a mailbox message straight into the receiving agent's conversation; off leaves it in the mailbox |
| Sleep after idle (minutes) | `60` (default), 0 to 10080 | A session idle longer than this, with a context above the size below, is not woken by another agent's message. 0 turns this off |
| Large session above (tokens) | `500000` (default), 0 to 1000000 | The context size the rule above starts at. 0 counts any size |
| Wake for messages up to (minutes) | `30` (default), 1 to 10080 | An older mailbox message goes to the Inbox and notifies, without starting a turn |
| Replies in a row | `12` (default), 1 to 100 | After this many, the next reply waits in the mailbox, so two agents cannot keep each other busy |
| Warn agents about edit conflicts | `on` (default), `off` | Refuse the first edit of a file another working session just edited |
| Warn when a file already read changes | `on` (default), `off` | With its next edit, tell a session once which files it read have since been changed by something else. Nothing is refused |
| Warn when sessions share a folder | `on` (default), `off` | The **Same folder** note and its notification. Two sessions editing one file are warned about either way |
| Conflict window (minutes) | `30` (default), 1 to 1440 | How long another session's edit counts as recent |
| Finished notices | `this-project` (default), `all-projects` | Whether finished and needs-you notices cover only this session's project folder or every open session |
| Notifications | `on` (default), `off` | What a session starts with; `/radar notify` changes one session |
| Keep history (days) | `7` (default), 7 to 365 | Read messages and agent records older than this are deleted when a session opens and once a day; unread messages are kept. Daily spend records stay for 13 months |
| Language | `auto` (default), `en`, `tr`, `de`, `fr`, `es`, `it`, `pt-br`, `ru`, `zh-cn`, `zh-tw`, `ja`, `ko`, `pl`, `cs` | The pane, status line and notices. `auto` follows the VS Code display language, or the system locale outside VS Code |
| Status line | `on` (default), `off` | What a session starts with; `/radar status` changes one session |
| Amber from (%) | `60` (default), 1 to 100 | Context fill and rate limits turn amber here |
| Red from (%) | `85` (default), 1 to 100 | Context fill and rate limits turn red here |

## How it works

- Context, cost and rate limits come from the engine's own `session.measure`
  event and `$.session.usage()`, the same figures as the built-in status line.
- Sessions and their status come from the read-only `ListAgents` tool, at
  start, after each turn (at most every 15 s) and once a minute. Project
  folders come from `~/.claude/sessions/*.json`, read only.
- Tab titles come from `~/.claude/projects/<folder>/<session id>.jsonl` (the
  last `/rename` title, else the last generated one), or from the other
  session's ledger when it runs session-radar.
- Spend, edits and waiting sessions are shared through one small file per
  session per day, `~/.claude/session-radar/ledger/<day>/<session id>.json`:
  cost, title, the question it waits on, and files edited within the conflict
  window. Each session writes only its own file. Days older than a week are
  added up once and the totals kept in the plugin's own store.
- Which files a session read, and when, stays in that session's memory and is
  not written anywhere. When the session edits a file, the modification times
  of the last 100 files it read are compared with those at reading; no file is
  opened and the project is not scanned. The ledger adds who made the change, and
  the card for a stopped session comes from the ledger alone.

- Messages with Codex and Antigravity are one JSON file each in
  `~/.claude/session-radar/bridge/messages/`, checked every 5 seconds. The
  CLI they run is copied to `~/.claude/session-radar/bridge/cli.mjs`. Each
  run of it inside Codex or Antigravity records its conversation in
  `bridge/agents/`, so a message can wake it.
- A session is asleep when no turn is running, the last one ended longer ago
  than the idle limit and the context is above the size limit. A mailbox message
  then stays in the mailbox. A message from another Claude session is taken
  before it starts a turn and added to the conversation, so the next turn you
  start reads it. The time of each session's last turn is kept for 30 days in
  the plugin's own store, so a resumed session counts from that turn.

The mod makes no model calls and no network requests. It writes the ledger,
the mailbox and its CLI: no file contents or prompts, only messages you or an
agent send. A changed reply limit is also written to
`~/.claude/session-radar/bridge/settings.json` for the CLI, and the Settings tab
saves to the plugin's own store. Waking an agent runs that agent's own command (`codex queue`,
`agy agentapi`) once per message. Delete `~/.claude/session-radar/` at any time; it is rebuilt
on the next turn, without the messages.

## Limitations

- A session held asleep does not tell the sender: the other Claude session, or
  agent, sees its message as sent and gets no answer until you give this one a
  turn.
- The sleep rule covers messages from other sessions and agents. Scheduled
  tasks, background task results and a `SendMessage` idle notice still wake a
  session.

- The registry and transcript layout are Claude Code internals. If they
  change, titles and project groups fall back to peer names.
- Monthly totals go back only as far as the records do. A range that the
  records do not fully cover says from which day it counts.
- Spend and conflicts only cover sessions that run session-radar. A session
  started before you installed it is included after it restarts.
- Conflicts are a heuristic: two sessions touching the same file does not mean
  their edits clash.
- An out-of-date read is a hint too: it goes by file, not by function, so a
  changed comment counts as well. It covers files opened with the Read tool, not
  ones seen only in search results or shell output. A change made while the
  session runs a command of its own counts as that command's, unless another
  Claude session recorded it. What was read is forgotten when the session is
  restarted.
- Edits made by a shell command count only when the command names the file, has
  something that writes (a redirect, `sed -i`, `mv`, a script's write call) and
  the file changed while it ran. A formatter or a glob that changes files it
  does not name is missed.
- Outside the terminal, mods have no clipboard path, so Copy runs the machine's
  clipboard tool (PowerShell `Set-Clipboard`, `pbcopy`, `wl-copy` or `xclip`).
  If none works, a toast shows the name.
- The status line is plain text and cannot be clicked.
- Codex with only its VS Code extension is not woken while idle: waking a
  thread needs Codex's daemon, which only the Codex CLI or app can start. The
  message waits in the thread and runs on its next turn.
- Antigravity is woken only while the IDE (or `agy`) holding the conversation
  is open, and after a restart only once its agent has run `inbox` again.
- Codex and Antigravity are reached once they have run the bridge CLI in that
  project, which the instructions from `/radar setup` make them do.

## Develop

```
git clone https://github.com/iatila/session-radar
cd session-radar
claude plugin validate .
claude plugin test .
node --test tests/cli.test.mjs
node --test tests/release.test.mjs
claude --plugin-dir .
```

`hooks/register.tsx` is the mod, `hooks/ledger.ts` and `hooks/inbox.ts` the
pure logic (conflicts and spend; messages and conversations),
`hooks/settings.ts` the settings the pane lists, `hooks/i18n.ts` and
`hooks/locales/` the translations, `types/index.d.ts` the state
types.
`bridge/protocol.mjs` is the mailbox format, shared by the mod and
`bridge/cli.mjs`, the CLI Codex and Antigravity run, which also wakes them;
`skills/bridge` tells the Claude agent how to use it.

To report a bug or send a change, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
