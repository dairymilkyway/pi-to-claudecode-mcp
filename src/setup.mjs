import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encodePowerShell, psLiteral } from './terminal.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (process.platform !== 'win32' || major < 22 || (major === 22 && minor < 18)) {
  console.error('Pi to Claude Code requires Windows and Node.js 22.18 or newer.');
  process.exit(1);
}

const run = (script) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(script)], { stdio: 'inherit' });
const preflight = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  foreach ($command in @('claude', 'pi', 'wt.exe')) {
    $resolved = Get-Command $command -ErrorAction Stop
    Write-Output "$command -> $($resolved.Source)"
  }
  & pi --version
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & claude --version
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} catch {
  Write-Output $_.Exception.Message
  exit 1
}
`;
const entry = fileURLToPath(new URL('./server.mjs', import.meta.url));
const register = `
& claude mcp add --scope user --transport stdio pi_bridge -- ${psLiteral(process.execPath)} ${psLiteral(entry)}
exit $LASTEXITCODE
`;
const doctor = process.argv.includes('--doctor');
const result = run(preflight + (doctor ? '' : register));
if (result.error) console.error(result.error.message);
if (!doctor && result.status === 0) console.log('Registered pi_bridge. Restart Claude Code, then open /mcp in a trusted project.');
if (!doctor && result.status !== 0) console.error('If pi_bridge is already installed, leave it in place or remove it explicitly with: claude mcp remove --scope user pi_bridge');
process.exit(result.status ?? 1);
