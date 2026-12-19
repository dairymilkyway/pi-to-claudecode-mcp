import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const extension = fileURLToPath(new URL('../pi/companion.ts', import.meta.url));
export const psLiteral = (value) => `'${value.replaceAll("'", "''")}'`;
export const encodePowerShell = (script) => Buffer.from(script, 'utf16le').toString('base64');

export function terminalArgs({ cwd, endpoint, token, title = 'Pi Companion' }) {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `Set-Location -LiteralPath ${psLiteral(cwd)}`,
    `$env:PI_BRIDGE_URL = ${psLiteral(endpoint)}`,
    `$env:PI_BRIDGE_TOKEN = ${psLiteral(token)}`,
    `try { & pi -e ${psLiteral(extension)} } finally { Remove-Item Env:PI_BRIDGE_URL, Env:PI_BRIDGE_TOKEN -ErrorAction SilentlyContinue }`,
  ].join('\n');
  return ['-w', 'new', 'new-tab', '--title', title, '--suppressApplicationTitle', 'powershell.exe',
    '-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', encodePowerShell(script)];
}

export function launchTerminal(options, onFailure) {
  if (process.platform !== 'win32') throw new Error('Opening Pi requires Windows Terminal on Windows.');
  const child = spawn('wt.exe', terminalArgs(options), { stdio: 'ignore', windowsHide: true });
  child.once('error', (error) => onFailure(`Could not start Windows Terminal: ${error.message}`));
  child.once('exit', (code) => {
    if (code) onFailure(`Windows Terminal exited with code ${code}.`);
  });
  child.unref();
}
