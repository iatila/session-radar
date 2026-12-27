## What changes and why

<!-- One change per pull request. Link the issue if there is one. -->

## How you tested it

<!-- Operating system, and terminal, VS Code or desktop. Add a screenshot if the pane or status line changes. -->

## Checklist

- [ ] `claude plugin validate .` passes
- [ ] `claude plugin test .` passes
- [ ] `node --test tests/cli.test.mjs` and `node --test tests/release.test.mjs` pass
- [ ] Tests and docs are updated where behavior changed
- [ ] No network requests, model calls, background processes or new dependencies
- [ ] New commands the plugin runs, files it writes, or changes to agent instructions are described above, or there are none
