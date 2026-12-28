# Releasing

People install session-radar straight from `main`, so every release has to leave
the code, the docs and the images telling the same story. This is the
maintainer's checklist.

## 1. Update everything the change touches

| If you changed | Update |
| --- | --- |
| Anything users notice | `CHANGELOG.md`, under **Unreleased** |
| A `/radar` command | `description` and `argumentHint` in `hooks/register.tsx`; **Commands** in `README.md`; `BRIDGE.md` for Codex and Antigravity commands |
| A text people read | the same key in every file in `hooks/locales/` (the release test compares them) |
| A setting | `hooks/settings.ts` and `userConfig` in `.claude-plugin/plugin.json` (the release test compares them); **Settings** in `README.md` |
| The pane or the status line | The images (see below) and their alt text in `README.md` |
| What the plugin reads, writes or runs | **How it works** and **Limitations** in `README.md`; **Security** in `BRIDGE.md`; **What a change must keep** in `CONTRIBUTING.md` |
| The bridge CLI, the message format or the agent instructions | `BRIDGE.md`; `skills/bridge/SKILL.md`; tell users in the release notes to run `/radar setup` again |
| The purpose or scope of the plugin | `README.md` intro; `description` in `plugin.json` and `marketplace.json`; the GitHub repository description and topics |
| Source layout or the checks | **Develop** in `README.md`; `CONTRIBUTING.md`; `.github/pull_request_template.md` |

### Images

```
node docs/images/render.mjs
```

This runs the demo session in `docs/images/scene.tsx` through the real plugin and
redraws `docs/pane.png`, `docs/inbox.png`, `docs/settings.png` and
`docs/statusline.png`. It needs
Claude Code and Chrome or Edge. Extend the scene when a new feature should be
visible, use made-up project names only, and look at the result before you commit
it.

The drawing copies the layout rules of the VS Code panel. Compare it with a real
pane after a Claude Code update, and adjust `render.mjs` if they differ.

## 2. Set the version

Patch for fixes, minor for new features or changed behavior.

1. Set `version` in `.claude-plugin/plugin.json`. Never reuse a published version:
   installed copies are stored by version number.
2. In `CHANGELOG.md`, turn **Unreleased** into `[x.y.z] - YYYY-MM-DD` and add its
   compare link at the bottom of the file.

## 3. Run the checks

```
claude plugin validate .
claude plugin test .
node --test tests/cli.test.mjs
node --test tests/release.test.mjs
```

`release.test.mjs` fails when the changelog, the command list, the settings table,
the README images or the agent instructions in `BRIDGE.md` have fallen behind the
code.

Then try the change in a real session with `claude --plugin-dir .`, and open
`/radar` in VS Code as well as in a terminal. Tests check what the plugin returns,
not how each app paints it. For example, VS Code tells buttons apart only by
`dimColor`: filled without it, outlined with it.

## 4. Merge and publish

`main` only accepts pull requests.

```
gh pr merge <number> --squash
gh release create vX.Y.Z --target main --title "vX.Y.Z" --notes-file <notes.md> --latest
```

Write the release notes for users: highlights, bug fixes, behavior changes, how to
upgrade, and a link to the changelog. Credit outside contributors by name, and link
images by tag so they never change.

## 5. After publishing

- Open the release page and the README on GitHub, and check that the images load.
- Update an installed copy from the `/plugin` menu, restart a session and open
  `/radar`.
- Close the issues the release fixes, with a link to it.

If a release turns out to be broken, publish a new patch version. Do not move the
tag or edit the released code: people may already have installed it.
