# session-radar

A side pane and status line for Claude Code that list the sessions open on your
machine, with their usage and cost, and warn you when two of them may be
editing the same file.

<p align="center">
  <img src="docs/pane.png" width="380" alt="The session-radar pane in VS Code: a conflict warning, this session, context and rate-limit rings, Claude, Codex and Antigravity tabs over the open sessions grouped by project, inbox conversations, spend, token mix and tool counts">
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
  sessions are busy in the same folder, or edited the same file in the last 30
  minutes. A session about to edit a file that another working session changed
  moments ago has that first edit refused once, naming the other session; the
  same edit repeated goes through.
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
- **Threaded inbox.** One conversation per Claude session, Codex or
  Antigravity, showing both sides. Open a thread to read messages in full and
  reply inline. History with Codex and Antigravity is restored when you reopen
  a session; history with other Claude sessions lasts until the session closes.

  <img src="docs/inbox.png" width="380" alt="The Inbox card: a Claude session and Antigravity with one new message each, and an open conversation with Codex showing a review request, Codex's findings and a Reply button">
- **Usage.** Context fill, 5-hour and 7-day rate limits, cost, turns, token mix
  and tool counts for this session, plus spend today and over 7 days across
  sessions.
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

In the pane, keys `1` to `4` switch between **All**, **Sessions**, **Usage**
and **Tools**; `r` refreshes, `c` copies the name, `s` and `n` toggle the
status line and notifications.

## Settings

Listed in `/config`; changes apply immediately.

| Setting | Values | Description |
| --- | --- | --- |
| Finished notices | `this-project` (default), `all-projects` | Whether finished and needs-you notices cover only this session's project folder or every open session |
| Warn agents about edit conflicts | `on` (default), `off` | Refuse the first edit of a file another working session edited in the last 30 minutes |
| Wake agents with messages | `on` (default), `off` | Put a mailbox message straight into the receiving agent's conversation; off leaves it in the mailbox |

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
  cost, title, the question it waits on, and files edited in the last 30
  minutes. Each session writes only its own file.

- Messages with Codex and Antigravity are one JSON file each in
  `~/.claude/session-radar/bridge/messages/`, checked every 5 seconds. The
  CLI they run is copied to `~/.claude/session-radar/bridge/cli.mjs`. Each
  run of it inside Codex or Antigravity records its conversation in
  `bridge/agents/`, so a message can wake it.

The mod makes no model calls and no network requests. It writes the ledger,
the mailbox and its CLI: no file contents or prompts, only messages you or an
agent send. Waking an agent runs that agent's own command (`codex queue`,
`agy agentapi`) once per message. Delete `~/.claude/session-radar/` at any time; it is rebuilt
on the next turn, without the messages.

## Limitations

- The registry and transcript layout are Claude Code internals. If they
  change, titles and project groups fall back to peer names.
- Spend and conflicts only cover sessions that run session-radar. A session
  started before you installed it is included after it restarts.
- Conflicts are a heuristic: two sessions touching the same file does not mean
  their edits clash.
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
`types/index.d.ts` the state types.
`bridge/protocol.mjs` is the mailbox format, shared by the mod and
`bridge/cli.mjs`, the CLI Codex and Antigravity run, which also wakes them;
`skills/bridge` tells the Claude agent how to use it.

To report a bug or send a change, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
