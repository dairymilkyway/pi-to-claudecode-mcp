# Agent guide

This repository bridges Claude Code and a visible, interactive Pi companion on Windows. Claude delegates an assignment; Pi runs it in the current workspace and returns a compact report.

## Where to start

- [README.md](README.md): read for installation, tool behavior, and the Windows smoke test.
- [GLOSSARY.md](GLOSSARY.md): read when changing or documenting pairing, assignment states, or result collection.
- [src/server.mjs](src/server.mjs) defines the MCP tool contract. [src/bridge.mjs](src/bridge.mjs) owns pairing and task state.
- [src/terminal.mjs](src/terminal.mjs) launches the window. [pi/companion.ts](pi/companion.ts) connects the visible Pi session.
- [test/bridge.test.mjs](test/bridge.test.mjs) covers MCP stdio, simulated pairing, and launcher arguments.

## Change rules

- Keep delegation non-blocking and result collection bounded. Preserve one active delegated assignment per bridge connection. Never automatically replay an interrupted assignment: Pi may already have edited files.
- Keep MCP stdout reserved for protocol messages. Send diagnostics to stderr without logging pairing tokens or transcripts.
- Keep the companion connection authenticated and on loopback. Pass assignment text through the bridge, not through PowerShell arguments. Preserve the user's execution policy and agent permissions.
- Treat file ownership as a coordination rule, not a sandbox. Update README examples when tool inputs, outputs, or setup change.

## Verify

1. If dependencies are missing, run `npm ci --ignore-scripts` from the repository root.
2. Run `npm test` and `git diff --check`. For behavior changes, cover the affected contract in the test suite.
3. For launcher or interactive-session changes, use the README smoke test on a signed-in Windows desktop. Report whether you actually saw Pi receive the assignment in a visible window; passing automated tests do not establish that.
