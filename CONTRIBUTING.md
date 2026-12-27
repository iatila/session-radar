# Contributing

Bug reports, ideas and pull requests are welcome.

## Report a bug or suggest a feature

[Open an issue](https://github.com/iatila/session-radar/issues/new). For a bug,
include:

- what you did, what you expected and what happened
- your operating system and where Claude Code runs (terminal, VS Code, desktop)
- the output of `claude --version`, and the session-radar version

Remove project names, paths and messages you do not want public from
screenshots and logs.

## Report a security problem

Do not open a public issue. Use
[private vulnerability reporting](https://github.com/iatila/session-radar/security/advisories/new);
only the maintainer sees it.

## Send a pull request

For anything larger than a small fix, open an issue first, so you do not spend
time on a change that will not be merged.

1. Fork the repository and create a branch from `main`.
2. Make one change per pull request.
3. Add or update a test when behavior changes, and update `README.md` or
   `BRIDGE.md` when what they describe changes.
4. Run the checks:

   ```
   claude plugin validate .
   claude plugin test .
   node --test tests/cli.test.mjs
   node --test tests/release.test.mjs
   ```

5. Try it in a real session with `claude --plugin-dir .`.
6. Open the pull request and fill in the template.

Leave the version number and `CHANGELOG.md` alone; the maintainer updates them
at release (see [RELEASING.md](RELEASING.md)). The README's
[Develop](README.md#develop) section says what each file does.

## What a change must keep

session-radar runs inside other people's Claude Code sessions, so these hold
for every change:

- No network requests and no model calls.
- No background process of its own.
- No new dependency without an issue that agrees on it first.
- The ledger and the mailbox never store prompts or file contents, only what
  the README lists.
- A new command the plugin runs, a new file it writes, or a change to the
  instructions agents read (`skills/`, `/radar setup`) is named in the pull
  request description.

## Review

The maintainer reads every line and runs the checks before merging, and may ask
for changes or decline a pull request that does not fit the project.
Contributions are released under the [MIT license](LICENSE).
