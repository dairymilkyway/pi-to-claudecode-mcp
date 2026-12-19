import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

const POLL_MS = 900;
const TYPE = 'pi-bridge-assignment';
type Assignment = { id: string; brief: string };
type Result = { id: string; status: 'completed' | 'failed' | 'interrupted'; report: string };

export default function companion(pi: ExtensionAPI) {
  const endpoint = process.env.PI_BRIDGE_URL;
  const token = process.env.PI_BRIDGE_TOKEN;
  // Do not pass the bridge capability to shell tools started by Pi.
  delete process.env.PI_BRIDGE_TOKEN;
  delete process.env.PI_BRIDGE_URL;
  if (!endpoint || !/^http:\/\/127\.0\.0\.1:\d+\/poll$/.test(endpoint) || !token) return;

  let context: ExtensionContext;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let connected = false;
  let assignment: Assignment | undefined;
  let submitted = false;
  let started = false;
  let finalText = '';
  let runError = '';
  let result: Result | undefined;

  async function exchange(body: object) {
    return fetch(endpoint!, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
  }

  function finish(status: Result['status'], report: string) {
    if (!assignment) return;
    result = { id: assignment.id, status, report: report.slice(0, 3000) };
    assignment = undefined;
    submitted = started = false;
    finalText = runError = '';
  }

  function deliver(task: Assignment) {
    submitted = true;
    context.ui.notify(`Claude delegated task ${task.id.slice(0, 8)}`, 'info');
    try {
      pi.sendMessage({
        customType: TYPE,
        display: true,
        details: { id: task.id },
        content: [
          'Assignment from Claude Code. Stay within the stated file and action boundaries.',
          'Do not delegate back to Claude. Report only changed files, tests run and results, and blockers.',
          'Do not report completion for work you did not do or tests you did not run.',
          '', task.brief,
        ].join('\n'),
      }, { triggerTurn: true, deliverAs: 'followUp' });
    } catch (error) {
      finish('failed', `Pi could not start the assignment: ${String(error)}`);
    }
  }

  async function poll() {
    try {
      const sending = result;
      const response = await exchange({ ready: !assignment && context.isIdle(), activeId: assignment?.id, result: sending });
      if (closed) return;
      if (response.status === 403) {
        context.ui.setStatus(TYPE, undefined);
        context.ui.notify('Claude bridge pairing expired. This Pi terminal is still usable manually.', 'warning');
        closed = true;
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { task } = await response.json() as { task?: Assignment };
      if (closed) return;
      if (result === sending) result = undefined;
      if (!assignment && task) assignment = task;
      connected = true;
      context.ui.setStatus(TYPE, assignment ? 'Claude: task assigned' : 'Claude: connected');
      if (assignment && !submitted && context.isIdle()) deliver(assignment);
    } catch {
      if (!closed) context.ui.setStatus(TYPE, connected ? 'Claude: reconnecting' : 'Claude: connecting');
    } finally {
      if (!closed) timer = setTimeout(() => void poll(), POLL_MS);
    }
  }

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') return;
    context = ctx;
    void poll();
  });
  pi.on('before_agent_start', (event) => {
    if (assignment && event.messageType === 'custom' && event.message.customType === TYPE &&
        (event.message.details as { id?: string } | undefined)?.id === assignment.id) started = true;
  });
  pi.on('message_end', ({ message }) => {
    if (!started || message.role !== 'assistant') return;
    finalText = message.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('\n').trim();
    runError = message.stopReason === 'error' || message.stopReason === 'length'
      ? 'Pi did not finish this response. Check its terminal for details.' : '';
  });
  pi.on('agent_settled', (event) => {
    if (!started) return;
    if (event.aborted) finish('interrupted', 'The Pi run was stopped. Check the working tree for partial edits.');
    else if (runError || !finalText) finish('failed', runError || 'Pi finished without a text report. Check its terminal.');
    else finish('completed', finalText);
  });
  pi.on('session_shutdown', async () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    if (context) await exchange({ closed: true, result }).catch(() => {});
  });
}
