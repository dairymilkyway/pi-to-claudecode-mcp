# Pi to Claude Code

**Delegate coding tasks from Claude Code to an interactive Pi terminal on Windows.**

Pi to Claude Code is a local [MCP](https://modelcontextprotocol.io/) bridge. Claude stays in your original session while Pi works in a separate, visible PowerShell window in the same project. You can watch Pi work, use its terminal yourself, or let Claude collect a short report when Pi finishes.

[Quick start](#quick-start) · [Usage](#usage) · [MCP tools](#mcp-tools) · [Troubleshooting](#troubleshooting) · [Development](#development)

![Claude-to-Pi workflow: Claude delegates through the local MCP bridge, Pi works in a visible terminal, and Claude collects the result.](docs/workflow.png)

## Quick start

**Requirements:** Windows Terminal, PowerShell, Git, Node.js **22.18+**, Claude Code, and Pi **1.10+**. Make sure `claude`, `pi`, and `wt.exe` are available from PowerShell. Claude Code and Pi use their own sign-in and model configuration.

From PowerShell, in a folder where you keep local tools:

```powershell
git clone https://github.com/dairymilkyway/pi-to-claudecode-mcp.git pi-to-claudecode
Set-Location pi-to-claudecode
npm ci --ignore-scripts
npm run setup
```

Setup registers `pi_bridge` in Claude Code at **user scope** and uses the absolute path to this checkout. Keep the checkout in place. Restart Claude Code, then open `/mcp` to verify that `pi_bridge` is connected. No administrator access or permission changes are required.

## Usage

Start Claude Code from the project you want Pi to use. For a read-only smoke test, ask Claude:

> Use `delegate_to_pi` with `newWindow: true`. Ask Pi to reply “Hello from Pi” without reading files, making edits, or running commands. Tell me the companion window’s title, then collect Pi’s reply.

You should see a new Windows Terminal window with a **Pi Companion** tab, and Claude should report Pi’s reply. If Pi asks you to trust the project or configure a model, handle that in Pi’s window.

For a real parallel task, give the agents separate files:

> Have Pi write tests in `tests/export.test.ts` while you implement the endpoint in `src/export.ts`. Agree on the expected behavior before delegating. Don’t edit Pi’s file while it’s working, and collect its report before wrapping up.

By default, Claude reuses the paired Pi window. If you can’t find it, ask Claude to open a fresh one with `newWindow: true`.

### Optional: automatic delegation

Once the smoke test passes, add an instruction to your project’s `CLAUDE.md` if you want Claude to decide when to delegate:

> For substantial work Pi can own independently, consider `pi_bridge` before investigating in depth. Give Pi a concise goal, file boundaries, and acceptance checks. Work only on non-overlapping files while Pi is busy. Collect its report and verify what matters without repeating its investigation. Keep small or tightly coupled tasks local.

## MCP tools

| Tool | Behavior |
| --- | --- |
| `delegate_to_pi` | Queues one assignment and returns immediately with a task ID and companion window title. Opens Pi when no companion is paired. `newWindow: true` pairs a fresh window without closing the old one; it is refused while a delegated task is active. |
| `pi_status` | Shows the project folder, companion window title, and current state, or reports the status of a specific task. It does not launch Pi. |
| `collect_pi_result` | Returns a report capped at 3,000 characters, not the transcript. Waits up to 20 seconds by default. Pass `waitSeconds: 0` for an immediate snapshot, or up to `45` for a longer wait. If the wait expires, the task keeps running. |

## How it works

Claude Code talks to the MCP server over stdio. The bridge launches Windows Terminal on demand. An extension loaded into the **visible Pi session** receives the assignment over an authenticated loopback connection and sends back Pi’s finished reply. The bridge does not pass assignments as PowerShell command arguments.

- Only one delegated assignment can be active per bridge connection. If Pi is busy with manual work, the assignment waits until Pi is idle.
- Pairing and task history live in the MCP process. Restarting or reconnecting Claude does not recover old task IDs or attach to a Pi window you opened manually.
- Pi runs with your normal permissions. File boundaries are a coordination rule, **not a sandbox**. Only delegate in trusted projects. Use separate Git worktrees if both agents need to edit the same files independently. Interrupted work is not rolled back.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `pi_bridge` is missing or disconnected | Run `npm run doctor` and `claude mcp get pi_bridge`. Check that the server points to this checkout, then restart Claude Code. |
| Pi doesn’t appear | Check that `wt.exe` opens Windows Terminal from PowerShell. If a companion is already paired but you can’t see it, try `newWindow: true`. |
| The task stays queued | Check the Pi window for a trust prompt, sign-in, model setup, or a startup error. The bridge reports startup failure after three minutes. |
| Claude still shows an old tool schema after an update | Run `claude mcp get pi_bridge`, verify the registered `src/server.mjs` path, pull updates in that checkout, and restart Claude Code. |
| PowerShell blocks `npm.ps1` | Try `npm.cmd` instead of changing the machine’s execution policy. |

**Update:** Run `git pull --ff-only` in the registered checkout, install dependencies again if `package-lock.json` changed, and restart Claude Code.

**Uninstall:** Run `claude mcp remove --scope user pi_bridge`. If you move the checkout, remove the old registration and rerun `npm run setup` from the new location.

## Development

```powershell
npm ci --ignore-scripts
npm test
```

The Node.js test suite covers MCP stdio, task lifecycle, simulated Pi pairing, result collection, and Windows launcher arguments. Use the smoke test above to verify window visibility on a signed-in Windows desktop.

| Path | Purpose |
| --- | --- |
| [`src/`](src/) | MCP server, bridge state, Windows Terminal launcher, and setup |
| [`pi/companion.ts`](pi/companion.ts) | Pi extension for receiving assignments and returning results |
| [`test/`](test/) | Automated tests |
| [`docs/`](docs/) | Workflow diagram |
