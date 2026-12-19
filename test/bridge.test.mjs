import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Bridge } from '../src/bridge.mjs';
import { terminalArgs } from '../src/terminal.mjs';
import companion from '../pi/companion.ts';

async function fixture(t) {
  const launches = [];
  let now = 0;
  const bridge = new Bridge({ cwd: process.cwd(), now: () => now, launch: (info, fail) => launches.push({ ...info, fail }) });
  await bridge.start();
  t.after(() => bridge.close());
  const poll = (body, token = launches.at(-1).token, headers = {}) => fetch(launches.at(-1).endpoint, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify(body),
  });
  return { bridge, launches, poll, advance: (ms) => { now += ms; } };
}

test('authorizes, waits for idle, acknowledges, caps output, and reuses terminal', async (t) => {
  const { bridge, launches, poll } = await fixture(t);
  const { taskId } = bridge.delegate('Write tests only.');
  assert.equal(bridge.status().terminal, 'starting');
  assert.throws(() => bridge.delegate('Duplicate work'), /already has task/);
  assert.equal((await poll({ ready: true }, 'wrong')).status, 403);
  assert.equal((await poll({ ready: true }, undefined, { Origin: 'https://example.test' })).status, 403);
  assert.deepEqual(await (await poll({ ready: false })).json(), {});
  assert.equal(bridge.status(taskId).status, 'queued');
  const offer = { task: { id: taskId, brief: 'Write tests only.' } };
  assert.deepEqual(await (await poll({ ready: true })).json(), offer);
  assert.deepEqual(await (await poll({ ready: true })).json(), offer);
  assert.deepEqual(await (await poll({ ready: true, activeId: taskId })).json(), {});
  await poll({ ready: true, result: { id: taskId, status: 'completed', report: 'x'.repeat(5000) } });
  assert.equal(bridge.status(taskId, true).report.length, 3000);
  assert.equal(bridge.status(taskId).report, undefined);
  bridge.delegate('Review only.');
  assert.equal(launches.length, 1);
});

test('opens a fresh titled window on request without superseding an active task', async (t) => {
  const { bridge, launches, poll } = await fixture(t);
  const first = bridge.delegate('Say hello');
  assert.equal(first.window, 'new');
  assert.throws(() => bridge.delegate('Other task', { newWindow: true }), /already has task/);
  await poll({ ready: true });
  await poll({ ready: true, result: { id: first.taskId, status: 'completed', report: 'Hello.' } });
  const second = bridge.delegate('Try a new window', { newWindow: true });
  assert.equal(second.window, 'new');
  assert.equal(launches.length, 2);
  assert.notEqual(second.windowTitle, first.windowTitle);
  assert.equal(bridge.status().windowTitle, second.windowTitle);
  assert.equal((await poll({ ready: true }, launches[0].token)).status, 403);
  assert.equal((await (await poll({ ready: true })).json()).task.id, second.taskId);
});

test('isolates closed/expired launch credentials; interrupted tasks are not retried', async (t) => {
  const { bridge, launches, poll, advance } = await fixture(t);
  const { taskId } = bridge.delegate('Task one');
  await poll({ ready: true });
  advance(16_000);
  assert.equal(bridge.status(taskId).status, 'interrupted');
  const next = bridge.delegate('Task two');
  assert.equal((await poll({ ready: true }, launches[0].token)).status, 403);
  await poll({ ready: true });
  await poll({ closed: true, result: { id: next.taskId, status: 'completed', report: 'Done.' } });
  assert.equal(bridge.status(next.taskId).status, 'completed');
  assert.equal(bridge.status().terminal, 'closed');
});

test('collection waits for a pending reply without starting another task', async (t) => {
  const { bridge, launches, poll } = await fixture(t);
  const { taskId } = bridge.delegate('Say hello');
  await poll({ ready: true });
  const waiting = bridge.collect(taskId, { waitMs: 1000 });
  await poll({ ready: true, result: { id: taskId, status: 'completed', report: 'Hello Claude.' } });
  assert.deepEqual(await waiting, { taskId, status: 'completed', report: 'Hello Claude.' });
  assert.equal(launches.length, 1);
});

test('a bounded collection timeout leaves the assignment running', async (t) => {
  const { bridge, poll } = await fixture(t);
  const { taskId } = bridge.delegate('Longer work');
  await poll({ ready: true });
  assert.deepEqual(await bridge.collect(taskId, { waitMs: 10 }), { taskId, status: 'running' });
  assert.equal(bridge.status().activeTaskId, taskId);
  const signal = AbortSignal.abort();
  await assert.rejects(bridge.collect(taskId, { waitMs: 1000, signal }), { name: 'AbortError' });
  assert.equal(bridge.status().activeTaskId, taskId);
});

test('reports launch failure and startup timeout', async (t) => {
  const { bridge, launches, advance } = await fixture(t);
  const first = bridge.delegate('One');
  launches[0].fail('Windows Terminal not found');
  assert.match(bridge.status(first.taskId).reason, /not found/);
  const second = bridge.delegate('Two');
  advance(180_000);
  assert.equal(bridge.status(second.taskId).status, 'failed');
});

test('Pi extension delivers in its existing session and reports final assistant text only', async (t) => {
  const { bridge, launches } = await fixture(t);
  const { taskId } = bridge.delegate('Implement the test.');
  const hooks = new Map();
  let deliver;
  const dispatched = new Promise((resolve) => { deliver = resolve; });
  process.env.PI_BRIDGE_URL = launches[0].endpoint;
  process.env.PI_BRIDGE_TOKEN = launches[0].token;
  companion({ on: (event, hook) => hooks.set(event, hook), sendMessage: deliver });
  t.after(() => hooks.get('session_shutdown')());
  hooks.get('session_start')({}, { mode: 'tui', isIdle: () => true, ui: { notify() {}, setStatus() {} } });
  const message = await Promise.race([dispatched, delay(2000, null, { ref: false })]);
  assert.equal(message.details.id, taskId);
  assert.equal(process.env.PI_BRIDGE_TOKEN, undefined);
  hooks.get('before_agent_start')({ messageType: 'custom', message });
  hooks.get('message_end')({ message: { role: 'assistant', content: [{ type: 'text', text: 'Reading the file.' }] } });
  hooks.get('message_end')({ message: { role: 'assistant', content: [{ type: 'text', text: 'Test added and passed.' }] } });
  hooks.get('agent_settled')({ aborted: false });
  for (let i = 0; i < 40 && bridge.status(taskId).status !== 'completed'; i++) await delay(50);
  assert.equal(bridge.status(taskId, true).report, 'Test added and passed.');
});

test('MCP stdio exposes all three tools without starting Pi', async (t) => {
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath,
    args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))] }));
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name),
    ['delegate_to_pi', 'pi_status', 'collect_pi_result']);
  const response = await client.callTool({ name: 'pi_status', arguments: {} });
  assert.deepEqual(JSON.parse(response.content[0].text), { workspace: process.cwd(), terminal: 'closed', activeTaskId: null, windowTitle: null });
});

test('launcher forces a new PowerShell window and quotes literal paths', () => {
  const args = terminalArgs({ cwd: "E:\\A project's folder;test", endpoint: 'http://127.0.0.1:1000/poll', token: 'token' });
  assert.deepEqual(args.slice(0, 3), ['-w', 'new', 'new-tab']);
  assert.ok(args.includes('powershell.exe'));
  assert.ok(args.includes('--suppressApplicationTitle'));
  const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  assert.ok(script.includes("Set-Location -LiteralPath 'E:\\A project''s folder;test'"));
  assert.ok(script.includes('& pi -e '));
});
