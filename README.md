# Pi to Claude Code

Launch Claude Code normally. On request, Claude can start a visible, interactive Pi session in a **new Windows Terminal window running PowerShell**, in the same project folder. Claude hands off a short coding assignment and gets a compact completion report while you can still work in either terminal.

![Claude-to-Pi workflow on Windows](docs/workflow.png)

## Install on another Windows machine

You need Git, Node.js **22.18 or newer**, Windows Terminal, Claude Code, and Pi **1.10 or newer**. `claude`, `pi`, and `wt.exe` must be available in PowerShell. Sign into Claude Code and configure a model/provider in Pi normally; this project doesn't install those apps or handle their credentials.

From PowerShell, in a folder where you keep tools:

```powershell
git clone https://github.com/dairymilkyway/pi-to-claudecode-mcp.git pi-to-claudecode
Set-Location pi-to-claudecode
npm ci --ignore-scripts
npm run setup
```

Setup checks the CLI prerequisites and registers the `pi_bridge` MCP server with Claude Code at **user scope**. It uses the absolute paths to Node and this checkout. Keep the checkout in place; if you move it, remove and re-register the server. Pi loads the supplied extension **only for companion launches**. No administrator access or permission bypass is needed.

**Prompt for an agent on the other machine:**

> Clone `https://github.com/dairymilkyway/pi-to-claudecode-mcp` into my tools folder. Read the README, run `npm ci --ignore-scripts`, `npm test`, and `npm run setup`, then verify `claude mcp get pi_bridge`. Stop and tell me if any prerequisite, sign-in, or interactive approval is missing. Don't change PowerShell execution policy or Claude permissions.

## First live check

1. Restart Claude Code from a trusted project folder. Open `/mcp` and check that `pi_bridge` is connected. Claude may ask permission to use the MCP tool.
2. Ask: **“Use `delegate_to_pi` to open Pi here. Ask Pi to find the project's test command without changing files. Then collect its result.”** Handle any Pi trust or model prompts in the new PowerShell window.
3. Verify the assignment appears inside interactive Pi, then check that Claude reports a task ID and collects its result. Ask for a second task and confirm it reuses the same Pi terminal.
4. For a parallel check: **“Give Pi the tests in `tests/…` and you handle implementation in `src/…`. Don't write files assigned to Pi. Continue while Pi works, then collect its report.”** Use actual paths in your project.

## How it works

- `delegate_to_pi`: launch on demand, or reuse the paired terminal, and return a task ID and window title immediately. If you can't see the paired window, ask Claude to call `delegate_to_pi` with `newWindow: true` to pair a fresh window. This leaves the old terminal open for manual use and is refused while a delegated task is active. If you are using Pi, queued work waits until Pi is idle.
- `pi_status`: check the workspace, companion title, terminal state, or task without starting Pi.
- `collect_pi_result`: wait up to 20 seconds by default for a report capped at 3,000 characters. Set `waitSeconds` to `0` for an immediate snapshot or up to `45` for a longer wait. If Pi is still working, it returns the current status without canceling or rerunning the task. It never returns the transcript.

Pairing and task history are scoped to the Claude MCP process. A reconnect/restart does not recover old tasks or attach to a Pi session you started manually. A disconnected Pi window can still be used manually. If a task is interrupted, check its window and the working tree before retrying: partial edits are not rolled back.

The bridge listens only on loopback and uses a one-time-per-launch pairing token. Assignments are sent over that connection, not interpolated into PowerShell commands. Pi operates with your normal permissions; file ownership in the same worktree is an instruction, **not a sandbox**. Only delegate in workspaces you trust. Use separate Git worktrees if both agents need to edit the same files; automatic worktree creation is not part of this version.

### Optional: let Claude choose when to delegate

Start with explicit requests. Once the live check passes, add this to the target project's `CLAUDE.md` if you want Claude to decide on its own:

> For substantial, separable coding work, consider `pi_bridge` before doing a deep dive yourself. Delegate a concise goal, file boundaries, and acceptance checks. Continue only on non-overlapping work, then collect Pi's short report. Don't repeat Pi's investigation by default. Keep small or tightly coupled changes local. Preserve normal tool permissions.

## Troubleshooting and removal

- `npm run doctor` checks PowerShell's command lookup and prints CLI versions. It doesn't register anything or check account sign-in.
- `claude mcp get pi_bridge` checks the registered server. If an existing registration points to an old checkout, remove it before running setup again.
- If no Pi appears, check that Windows Terminal is installed and its `wt.exe` alias is enabled. If the window opens but the task stays queued, inspect it for a first-run prompt or startup error. The bridge reports a startup failure after three minutes.
- If npm is blocked by your PowerShell execution policy, try `npm.cmd` from PowerShell. Don't bypass machine policy to run an agent.
- Remove registration: `claude mcp remove --scope user pi_bridge`.
- Run automated checks: `npm test`. They cover MCP stdio, simulated Pi integration, task state, and launcher arguments. A real two-terminal smoke test requires signed-in apps and a Windows desktop session.
